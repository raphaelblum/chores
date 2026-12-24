// The reminders: from the reminder time on, each member with a linked phone is
// told what newly fell due for them (SPEC.md "Reminders"). That is usually one
// notification in the morning, and another when a task is added for today. The
// `reminders` table remembers what was announced to whom, so a pass can be
// repeated at any time without announcing anything twice.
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
 * How long the tasks to announce have to be left alone first. Somebody setting
 * the app up or planning the day adds one task after the other, and with a pass
 * every minute each would become a notification of its own, on both phones.
 */
const QUIET_MS = 3 * 60_000;
/** A phone shows only a few lines; more titles would push out the rest. */
const MAX_TITLES = 8;

export interface ReminderRun {
  /** The members who got a notification in this pass. */
  sent: number[];
  /** Whether a member is still waiting because a push failed. */
  retry: boolean;
}

interface MemberRow {
  id: number;
  name: string;
  notify_service: string | null;
}

interface DueTask {
  id: number;
  title: string;
  due_on: IsoDate;
  changed_at: string;
}

/** What went out to a member in one notification. */
interface Announcement {
  memberId: number;
  tasks: DueTask[];
  at: Date;
}

/** What a process remembers between passes; a restart may forget it. */
interface Progress {
  /**
   * What went out but isn't in the `reminders` table yet. Usually empty; if
   * the table can't be written (disk full), this keeps the push from
   * repeating every minute.
   */
  unrecorded: Announcement[];
  /** When the last push to a member failed, in milliseconds. */
  failedAt: Map<number, number>;
}

const progressOf = new WeakMap<DatabaseSync, Progress>();

/**
 * One pass, safe to repeat. From the reminder time on, it sends every member
 * with a working phone link what is due and wasn't announced to them yet, as
 * soon as nobody is working on those tasks any more. Once `stopped` says so, no
 * further push is started.
 */
export async function runReminders(
  db: DatabaseSync,
  ha: HomeAssistant,
  clock: Clock,
  stopped: () => boolean = () => false,
): Promise<ReminderRun> {
  const run: ReminderRun = { sent: [], retry: false };
  const today = clock.today();
  if (!ha.available) return run;
  if (clock.time() < (readSetting(db, "reminder_time") ?? "08:00")) return run;

  let progress = progressOf.get(db);
  if (!progress) {
    progress = { unrecorded: [], failedAt: new Map() };
    progressOf.set(db, progress);
  }

  const ids = db.prepare("SELECT id FROM members ORDER BY position").all() as { id: number }[];
  const linked = db.prepare(
    `SELECT id, name, notify_service FROM members
     WHERE id = ? AND notify_service IS NOT NULL AND notify_broken = 0`,
  );

  for (const { id } of ids) {
    // Read only now: while the push before this one was under way, the member
    // may have linked another phone.
    const member = linked.get(id) as (MemberRow & { notify_service: string }) | undefined;
    if (!member) continue;
    const failedAt = progress.failedAt.get(member.id);
    if (failedAt !== undefined && isWithin(RETRY_AFTER_MS, failedAt, clock)) {
      run.retry = true;
      continue;
    }
    const batch = newlyDue(db, member.id, today).filter(
      (task) => !isUnrecorded(progress, member.id, task),
    );
    const [first] = batch;
    if (!first) continue;
    // Held back as a whole, so that what belongs together arrives together.
    if (batch.some((task) => isWithin(QUIET_MS, Date.parse(task.changed_at), clock))) continue;

    const notification: Notification = {
      ...wording(batch, today, otherOverdue(db, member.id, today, batch)),
      // A tag of its own, so that it replaces no other notification: no task is
      // announced twice to a member for the same due date.
      data: await notificationData(ha, `chores-${member.id}-${first.id}-${first.due_on}`),
    };
    if (stopped()) return run;
    try {
      await ha.notify(member.notify_service, notification);
    } catch (err) {
      if (err instanceof UnknownPhoneError) {
        markBroken(db, member.id, member.notify_service);
        console.error(`Reminders: Home Assistant doesn't know the phone of member ${member.id}`);
      } else {
        run.retry = true;
        progress.failedAt.set(member.id, clock.now().getTime());
        console.error(`Reminders: push to member ${member.id} failed, will retry: ${reason(err)}`);
      }
      continue;
    }
    progress.failedAt.delete(member.id);
    progress.unrecorded.push({ memberId: member.id, tasks: batch, at: clock.now() });
    run.sent.push(member.id);
    record(db, progress);
  }

  // Makes up for what an earlier pass couldn't record, so that a restart
  // doesn't repeat it. At the end, so that it can't hold up a push.
  record(db, progress);
  return run;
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
 * A notification to try the link out. Throws HttpError 404 (unknown member) or
 * 422 (no phone linked), and UnknownPhoneError after marking the link broken
 * when Home Assistant doesn't know the phone.
 */
export async function sendTestNotification(
  db: DatabaseSync,
  ha: HomeAssistant,
  memberId: number,
): Promise<void> {
  const member = db
    .prepare("SELECT id, name, notify_service FROM members WHERE id = ?")
    .get(memberId) as MemberRow | undefined;
  if (!member) throw httpMessage(404, "Diese Person gibt es nicht.");
  const service = member.notify_service;
  if (service === null) throw httpMessage(422, `Für ${member.name} ist kein Handy verknüpft.`);

  const notification: Notification = {
    title: "Chores",
    message: "Test: So kommen deine Erinnerungen an.",
    data: await notificationData(ha, "chores-test"),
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

/** What is due for a member and wasn't announced to them for that due date. */
function newlyDue(db: DatabaseSync, memberId: number, today: IsoDate): DueTask[] {
  return db
    .prepare(
      `SELECT id, title, due_on, changed_at FROM tasks
       WHERE deleted_at IS NULL AND done_at IS NULL AND remind = 1 AND due_on <= :today
         AND (assignee_id = :member OR assignee_id IS NULL)
         AND NOT EXISTS (
           SELECT 1 FROM reminders r
           WHERE r.task_id = tasks.id AND r.member_id = :member AND r.due_on = tasks.due_on
         )
       ORDER BY due_on, id`,
    )
    .all({ today, member: memberId }) as unknown as DueTask[];
}

/** How many more tasks are overdue for a member, whether or not they remind. */
function otherOverdue(
  db: DatabaseSync,
  memberId: number,
  today: IsoDate,
  batch: DueTask[],
): number {
  const inBatch = new Set(batch.map((task) => task.id));
  const overdue = db
    .prepare(
      `SELECT id FROM tasks
       WHERE deleted_at IS NULL AND done_at IS NULL AND due_on < :today
         AND (assignee_id = :member OR assignee_id IS NULL)`,
    )
    .all({ today, member: memberId }) as { id: number }[];
  return overdue.filter((task) => !inBatch.has(task.id)).length;
}

function wording(
  batch: DueTask[],
  today: IsoDate,
  others: number,
): Pick<Notification, "title" | "message"> {
  const dueToday = batch.filter((task) => task.due_on === today);
  const overdue = batch.filter((task) => task.due_on < today);
  const lines: string[] = [];
  let title: string;
  if (dueToday.length > 0) {
    title = heading("Heute fällig", dueToday.length);
    lines.push(titles(dueToday));
    if (overdue.length > 0) lines.push(`Überfällig: ${titles(overdue)}`);
  } else {
    title = heading("Überfällig", overdue.length);
    lines.push(titles(overdue));
  }
  if (others > 0) {
    lines.push(
      `Außerdem noch offen: ${others} ${others === 1 ? "überfällige Aufgabe" : "überfällige Aufgaben"}`,
    );
  }
  return { title, message: lines.join("\n") };
}

function heading(what: string, count: number): string {
  return count === 1 ? what : `${what}: ${count} Aufgaben`;
}

function titles(tasks: DueTask[]): string {
  const shown = tasks.slice(0, MAX_TITLES).map((task) => task.title).join(", ");
  const rest = tasks.length - MAX_TITLES;
  return rest > 0 ? `${shown} und ${rest} weitere` : shown;
}

/** The companion app's options: a repeated push replaces the one with its tag. */
async function notificationData(ha: HomeAssistant, tag: string): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = { tag, group: "chores", channel: "Chores" };
  const path = await ha.panelPath();
  // iOS opens `url`, Android `clickAction`.
  if (path !== null) Object.assign(data, { url: path, clickAction: path });
  return data;
}

/** Writes down what was announced and forgets it here only once that worked. */
function record(db: DatabaseSync, progress: Progress): void {
  if (progress.unrecorded.length === 0) return;
  inTransaction(db, () => {
    const insert = db.prepare(
      "INSERT OR IGNORE INTO reminders (task_id, member_id, due_on, sent_at) VALUES (?, ?, ?, ?)",
    );
    for (const { memberId, tasks, at } of progress.unrecorded) {
      for (const task of tasks) insert.run(task.id, memberId, task.due_on, at.toISOString());
    }
  });
  progress.unrecorded = [];
}

function isUnrecorded(progress: Progress, memberId: number, task: DueTask): boolean {
  return progress.unrecorded.some(
    (sent) =>
      sent.memberId === memberId &&
      sent.tasks.some(({ id, due_on }) => id === task.id && due_on === task.due_on),
  );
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
