// The reminders: from the reminder time on, each member with a linked phone has
// a card on the lock screen with everything that is due for them (SPEC.md
// "Reminders"). It is a Live Activity of the companion app: neither a tap nor
// "clear all" removes it, only swiping away that very card. It follows what
// gets done, goes when nothing is left, and comes back every few hours.
//
// The `cards` table remembers which card a phone has, the `reminders` table
// what was announced to whom, so a pass can be repeated at any time.
import type { DatabaseSync } from "node:sqlite";
import type { IsoDate } from "../shared/dates.ts";
import type { Clock } from "./clock.ts";
import { inTransaction, readSetting } from "./db.ts";
import { UnknownPhoneError, type HomeAssistant, type Notification } from "./homeassistant.ts";
import { httpMessage } from "./http.ts";

const FIRST_PASS_MS = 5_000;
const PASS_EVERY_MS = 60_000;
const RETRY_AFTER_MS = 10 * 60_000;
/**
 * How long until the card comes back, whether or not it was swiped away: the
 * phone doesn't tell. Also well below the eight hours after which iOS ends it.
 */
const REPEAT_AFTER_MS = 3 * 60 * 60_000;
/** From this time of day on nothing is repeated until the next morning. */
const LAST_REPEAT = "21:00";
/**
 * How long the tasks to announce have to be left alone first. Somebody setting
 * the app up or planning the day adds one task after the other, and with a pass
 * every minute each would become a notification of its own, on both phones.
 */
const QUIET_MS = 3 * 60_000;
/** The card shows two lines; more titles would only be cut off. */
const MAX_TITLES = 4;
/** Fixed, because older companion apps can't change the title of a card. */
const CARD_TITLE = "Zu erledigen";

export interface ReminderRun {
  /** The members who got a new card in this pass, which makes a sound. */
  sent: number[];
  /** Whether a member is still waiting because a push failed. */
  retry: boolean;
}

interface MemberRow {
  id: number;
  name: string;
  notify_service: string | null;
  notify_broken: number;
}

interface DueTask {
  id: number;
  title: string;
  due_on: IsoDate;
  changed_at: string;
  /** Whether this occurrence was announced to the member already. */
  announced: number;
}

/** The card a member's phone was last sent. */
interface Card {
  /** The phone it is on, which may not be the linked one any more. */
  service: string;
  tag: string;
  message: string;
  /** When it was sent as a new card, ISO timestamp in UTC. */
  sent_at: string;
}

/** What went out to a member but isn't in the database yet. */
interface Unsaved {
  /** Null once the card was taken off the phone. */
  card: Card | null;
  announced: { task: DueTask; at: string }[];
}

/** What a process remembers between passes; a restart may forget it. */
interface Progress {
  /**
   * By member. Usually empty; if the database can't be written (disk full),
   * this keeps the push from repeating every minute.
   */
  unsaved: Map<number, Unsaved>;
  /** When the last push to a member failed, in milliseconds. */
  failedAt: Map<number, number>;
}

const progressOf = new WeakMap<DatabaseSync, Progress>();

/**
 * One pass, safe to repeat: brings the card on every linked phone in line with
 * what is due. Once `stopped` says so, no further push is started.
 */
export async function runReminders(
  db: DatabaseSync,
  ha: HomeAssistant,
  clock: Clock,
  stopped: () => boolean = () => false,
): Promise<ReminderRun> {
  const run: ReminderRun = { sent: [], retry: false };
  if (!ha.available) return run;

  let progress = progressOf.get(db);
  if (!progress) {
    progress = { unsaved: new Map(), failedAt: new Map() };
    progressOf.set(db, progress);
  }

  const ids = db.prepare("SELECT id FROM members ORDER BY position").all() as { id: number }[];
  for (const { id } of ids) {
    if (stopped()) return run;
    const failedAt = progress.failedAt.get(id);
    if (failedAt !== undefined && isWithin(RETRY_AFTER_MS, failedAt, clock)) {
      run.retry = true;
      continue;
    }
    // Read only now: while the push before this one was under way, the member
    // may have linked another phone.
    const member = readMember(db, id);
    if (!member) continue;
    const linked = member.notify_broken ? null : member.notify_service;

    const old = currentCard(db, progress, id);
    if (old && old.service !== linked) {
      // Tried once only: the phone is most likely gone.
      try {
        await ha.notify(old.service, clearing(old));
      } catch (err) {
        console.error(`Reminders: card of member ${id} left on the old phone: ${reason(err)}`);
      }
      remember(progress, id, null);
      save(db, progress);
      if (stopped()) return run;
    }
    if (linked === null) continue;

    const before = progress.unsaved.get(id);
    try {
      if (await updateCard(db, ha, clock, progress, id, linked, stopped)) run.sent.push(id);
      progress.failedAt.delete(id);
    } catch (err) {
      if (err instanceof UnknownPhoneError) {
        markBroken(db, id, linked);
        console.error(`Reminders: Home Assistant doesn't know the phone of member ${id}`);
      } else {
        run.retry = true;
        progress.failedAt.set(id, clock.now().getTime());
        console.error(`Reminders: push to member ${id} failed, will retry: ${reason(err)}`);
      }
    }
    // Only after a push: an earlier one that still can't be saved must not
    // keep the next member from getting theirs.
    if (progress.unsaved.get(id) !== before) save(db, progress);
  }

  // Makes up for what an earlier pass couldn't save, so that a restart doesn't
  // repeat it. At the end, so that it can't hold up a push.
  save(db, progress);
  return run;
}

/**
 * Sends one phone what its card lacks, if anything. Returns whether that was a
 * new card. What went out is remembered in `progress`, for the caller to save.
 */
async function updateCard(
  db: DatabaseSync,
  ha: HomeAssistant,
  clock: Clock,
  progress: Progress,
  memberId: number,
  service: string,
  stopped: () => boolean,
): Promise<boolean> {
  const today = clock.today();
  const time = clock.time();
  const card = currentCard(db, progress, memberId);
  const due = dueTasks(db, progress, memberId, today);

  const removeCard = async (): Promise<void> => {
    if (!card) return;
    await ha.notify(service, clearing(card));
    remember(progress, memberId, null);
  };

  // During the night the card can only go, once everything on it is done.
  if (time < (readSetting(db, "reminder_time") ?? "08:00")) {
    if (!due.some((task) => task.announced)) await removeCard();
    return false;
  }
  if (due.length === 0) {
    await removeCard();
    return false;
  }

  // What would make the phone ring is held back as a whole, so that what
  // belongs together arrives together.
  const fresh = due.filter((task) => !task.announced);
  const ringing = card ? fresh : due;
  if (ringing.some((task) => isWithin(QUIET_MS, Date.parse(task.changed_at), clock))) return false;

  const message = wording(due, today);
  const repeat =
    time < LAST_REPEAT &&
    (!card || !isWithin(REPEAT_AFTER_MS, Date.parse(card.sent_at), clock));

  if (fresh.length === 0 && !repeat) {
    if (card && card.message !== message) {
      const data = { ...(await cardData(ha, card.tag, due.length)), silent: true };
      if (stopped()) return false;
      await ha.notify(service, { title: CARD_TITLE, message, data });
      remember(progress, memberId, { ...card, message });
    }
    return false;
  }

  // A new card under a tag of its own instead of an update: Home Assistant may
  // not have heard that the old one was swiped away or has expired, and would
  // send the update into the void.
  const now = clock.now();
  const tag = `chores-${memberId}-${now.getTime()}`;
  const data = await cardData(ha, tag, due.length);
  if (stopped()) return false;
  await removeCard();
  if (stopped()) return false;
  await ha.notify(service, { title: CARD_TITLE, message, data });
  const sent_at = now.toISOString();
  remember(progress, memberId, { service, tag, message, sent_at }, fresh);
  return true;
}

/**
 * Runs a pass every minute until stopped. `stop` resolves when the pass under
 * way is over: a push that went out but wasn't recorded would go out again
 * after the restart.
 */
export function startReminders(
  db: DatabaseSync,
  ha: HomeAssistant,
  clock: Clock,
): { stop(): Promise<void> } {
  let stopped = false;
  let timer: NodeJS.Timeout;
  let running = Promise.resolve();

  // The next pass is only scheduled when this one is over, so they never overlap.
  function schedule(ms: number): void {
    timer = setTimeout(() => (running = pass()), ms);
    timer.unref();
  }

  async function pass(): Promise<void> {
    try {
      // Asked until it is answered: after a power cut the add-on may be up
      // before Home Assistant is.
      if (!process.env.TZ && clock.timeZone === undefined) {
        const zone = await ha.timeZone();
        if (zone !== null) clock.timeZone = zone;
      }
      if (!stopped) await runReminders(db, ha, clock, () => stopped);
    } catch (err) {
      console.error(`Reminders: pass failed: ${reason(err)}`);
    }
    if (!stopped) schedule(PASS_EVERY_MS);
  }

  schedule(FIRST_PASS_MS);
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      return running;
    },
  };
}

/**
 * A card like that of the reminders, to try the link out. Throws HttpError 404 (unknown member) or
 * 422 (no phone linked), and UnknownPhoneError after marking the link broken
 * when Home Assistant doesn't know the phone.
 */
export async function sendTestNotification(
  db: DatabaseSync,
  ha: HomeAssistant,
  clock: Clock,
  memberId: number,
): Promise<void> {
  const member = readMember(db, memberId);
  if (!member) throw httpMessage(404, "Diese Person gibt es nicht.");
  const service = member.notify_service;
  if (service === null) throw httpMessage(422, `Für ${member.name} ist kein Handy verknüpft.`);

  const notification: Notification = {
    title: "Test",
    message: "So sehen deine Erinnerungen aus. Diese hier kannst du wegwischen.",
    data: await cardData(ha, `chores-test-${clock.now().getTime()}`),
  };
  try {
    await ha.notify(service, notification);
  } catch (err) {
    if (err instanceof UnknownPhoneError) markBroken(db, member.id, service);
    throw err;
  }
  // The phone is evidently back. Left marked, it would pass every test and
  // still never get a reminder.
  db.prepare("UPDATE members SET notify_broken = 0 WHERE id = ? AND notify_service = ?").run(
    member.id,
    service,
  );
}

function readMember(db: DatabaseSync, id: number): MemberRow | undefined {
  return db
    .prepare("SELECT id, name, notify_service, notify_broken FROM members WHERE id = ?")
    .get(id) as MemberRow | undefined;
}

/** Everything a member is to be reminded of, the longest overdue first. */
function dueTasks(
  db: DatabaseSync,
  progress: Progress,
  memberId: number,
  today: IsoDate,
): DueTask[] {
  const tasks = db
    .prepare(
      `SELECT id, title, due_on, changed_at, EXISTS (
           SELECT 1 FROM reminders r
           WHERE r.task_id = tasks.id AND r.member_id = :member AND r.due_on = tasks.due_on
         ) AS announced
       FROM tasks
       WHERE deleted_at IS NULL AND done_at IS NULL AND remind = 1 AND due_on <= :today
         AND (assignee_id = :member OR assignee_id IS NULL)
       ORDER BY due_on, id`,
    )
    .all({ today, member: memberId }) as unknown as DueTask[];
  const unsaved = progress.unsaved.get(memberId)?.announced ?? [];
  return tasks.map((task) =>
    unsaved.some((sent) => sent.task.id === task.id && sent.task.due_on === task.due_on)
      ? { ...task, announced: 1 }
      : task,
  );
}

function wording(due: DueTask[], today: IsoDate): string {
  const dueToday = due.filter((task) => task.due_on === today);
  const overdue = due.filter((task) => task.due_on < today);
  if (overdue.length === 0) return titles(dueToday);
  const lines = [`Überfällig: ${titles(overdue)}`];
  if (dueToday.length > 0) lines.push(`Heute: ${titles(dueToday)}`);
  return lines.join("\n");
}

function titles(tasks: DueTask[]): string {
  const shown = tasks.slice(0, MAX_TITLES).map((task) => task.title).join(", ");
  const rest = tasks.length - MAX_TITLES;
  return rest > 0 ? `${shown} und ${rest} weitere` : shown;
}

/**
 * The companion app's options for a card. An app or a Home Assistant too old
 * for Live Activities shows an ordinary notification instead.
 */
async function cardData(
  ha: HomeAssistant,
  tag: string,
  count?: number,
): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = {
    tag,
    group: "chores",
    channel: "Chores",
    live_update: true,
    notification_icon: "mdi:broom",
  };
  // Stands in the corner of the card and in the Dynamic Island.
  if (count !== undefined) data.critical_text = String(count);
  const path = await ha.panelPath();
  // iOS opens `url`, Android `clickAction`.
  if (path !== null) Object.assign(data, { url: path, clickAction: path });
  return data;
}

/** The companion app's command that takes a card off the phone. */
function clearing(card: Card): Notification {
  return { title: CARD_TITLE, message: "clear_notification", data: { tag: card.tag } };
}

/** The card on a member's phone, as far as the app knows. */
function currentCard(db: DatabaseSync, progress: Progress, memberId: number): Card | null {
  const unsaved = progress.unsaved.get(memberId);
  if (unsaved) return unsaved.card;
  const row = db
    .prepare("SELECT service, tag, message, sent_at FROM cards WHERE member_id = ?")
    .get(memberId) as Card | undefined;
  return row ?? null;
}

function remember(
  progress: Progress,
  memberId: number,
  card: Card | null,
  announced: DueTask[] = [],
): void {
  const before = progress.unsaved.get(memberId)?.announced ?? [];
  const now = card ? announced.map((task) => ({ task, at: card.sent_at })) : [];
  progress.unsaved.set(memberId, { card, announced: [...before, ...now] });
}

/** Writes down what went out and forgets it here only once that worked. */
function save(db: DatabaseSync, progress: Progress): void {
  if (progress.unsaved.size === 0) return;
  inTransaction(db, () => {
    const announce = db.prepare(
      "INSERT OR IGNORE INTO reminders (task_id, member_id, due_on, sent_at) VALUES (?, ?, ?, ?)",
    );
    const remove = db.prepare("DELETE FROM cards WHERE member_id = ?");
    const insert = db.prepare(
      "INSERT INTO cards (member_id, service, tag, message, sent_at) VALUES (?, ?, ?, ?, ?)",
    );
    for (const [memberId, { card, announced }] of progress.unsaved) {
      for (const { task, at } of announced) announce.run(task.id, memberId, task.due_on, at);
      remove.run(memberId);
      if (card) insert.run(memberId, card.service, card.tag, card.message, card.sent_at);
    }
  });
  progress.unsaved.clear();
}

/** Only for the phone that was tried: another may have been linked meanwhile. */
function markBroken(db: DatabaseSync, memberId: number, service: string): void {
  db.prepare("UPDATE members SET notify_broken = 1 WHERE id = ? AND notify_service = ?").run(
    memberId,
    service,
  );
}

/**
 * Whether less than `ms` have passed since an instant in milliseconds. One in
 * the future means the clock was set back; waiting for it to catch up could
 * take all day.
 */
function isWithin(ms: number, instant: number, clock: Clock): boolean {
  const since = clock.now().getTime() - instant;
  return since >= 0 && since < ms;
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
