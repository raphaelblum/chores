// The reminders with a faked Home Assistant and a clock that is set by
// hand: who gets what, when, in which words, and never twice.
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, mock, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { fixedClock, systemClock, type FixedClock } from "./clock.ts";
import { openDb, writeSetting } from "./db.ts";
import { addTask, oneOff } from "./fixtures.ts";
import { UnknownPhoneError, type HomeAssistant, type Notification } from "./homeassistant.ts";
import { HttpError, httpMessage } from "./http.ts";
import { setUpMembers, updateMember } from "./members.ts";
import { runReminders, sendTestNotification, startReminders } from "./reminders.ts";
import { updateTask } from "./tasks.ts";

const TODAY = "2027-05-10";
const YESTERDAY = "2027-05-09";
const ANNA = 1;
const BEN = 2;
const PHONE = { [ANNA]: "mobile_app_anna", [BEN]: "mobile_app_ben" };

interface FakeHa extends HomeAssistant {
  available: boolean;
  sent: ({ service: string } & Notification)[];
  /** What a push to a phone fails with, as long as it is set. */
  failing: Record<string, Error>;
  zone: string | null;
  panel: string | null;
}

function fakeHa(): FakeHa {
  return {
    available: true,
    sent: [],
    failing: {},
    zone: null,
    panel: "/local_chores",
    phones: async () => [],
    async notify(service, notification) {
      const failure = this.failing[service];
      if (failure) throw failure;
      this.sent.push({ service, ...notification });
    },
    async timeZone() {
      return this.zone;
    },
    async panelPath() {
      return this.panel;
    },
  };
}

let db: DatabaseSync;
let ha: FakeHa;
let clock: FixedClock;

beforeEach(() => {
  db = openDb(":memory:");
  const member = db.prepare(
    "INSERT INTO members (id, name, position, notify_service) VALUES (?, ?, ?, ?)",
  );
  member.run(ANNA, "Anna", 0, PHONE[ANNA]!);
  member.run(BEN, "Ben", 1, PHONE[BEN]!);
  ha = fakeHa();
  clock = fixedClock(`${TODAY}T08:00:00Z`);
  // Failures are logged; the tests cause them on purpose.
  mock.restoreAll();
  mock.method(console, "error", () => {});
});

/** A shared one-off task, by default Anna's, due today and last touched long ago. */
function task(title: string, over: Partial<Record<string, string | number | null>> = {}): number {
  const row = {
    kind: "one_off",
    due_on: TODAY,
    visibility: "shared",
    assignee_id: ANNA,
    remind: 1,
    created_at: "2027-01-01T00:00:00Z",
    changed_at: "2027-01-01T00:00:00Z",
    done_at: null,
    deleted_at: null,
    ...over,
    title,
  };
  const names = Object.keys(row);
  const out = db
    .prepare(`INSERT INTO tasks (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
    .run(...Object.values(row));
  return Number(out.lastInsertRowid);
}

/** The clock at a time of TODAY, `08:01`. */
const at = (time: string) => clock.set(`${TODAY}T${time}:00Z`);
const run = () => runReminders(db, ha, clock);
const CLEAR = "clear_notification";
/** What went out, in short: `+` a new card, `~` a silent update, `-` a removal. */
const pushes = () =>
  ha.sent.map(({ message, data }) =>
    message === CLEAR ? "-" : `${data?.silent ? "~" : "+"} ${message}`,
  );
const tags = () => ha.sent.map((sent) => sent.data?.tag);
const complete = (id: number) => {
  const now = clock.now().toISOString();
  db.prepare("UPDATE tasks SET done_at = ?, changed_at = ? WHERE id = ?").run(now, now, id);
};
const cards = () => db.prepare("SELECT member_id, service FROM cards ORDER BY member_id").all()
  .map((row) => Object.values(row));
const services = () => ha.sent.map((sent) => sent.service);
const reminderRows = () =>
  db
    .prepare("SELECT task_id, member_id, due_on FROM reminders ORDER BY task_id, member_id, due_on")
    .all()
    .map((row) => Object.values(row));
const broken = (id: number) =>
  (db.prepare("SELECT notify_broken AS b FROM members WHERE id = ?").get(id) as { b: number }).b;

test("waits for the reminder time, then sends", async () => {
  const id = task("Müll");
  clock.set(`${TODAY}T07:59:00Z`);
  await run();
  assert.equal(ha.sent.length, 0);

  clock.set(`${TODAY}T08:00:00Z`);
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  assert.deepEqual(ha.sent, [
    {
      service: "mobile_app_anna",
      title: "Zu erledigen",
      message: "Müll",
      data: {
        tag: `chores-${ANNA}-${clock.now().getTime()}`,
        group: "chores",
        channel: "Chores",
        live_update: true,
        notification_icon: "mdi:broom",
        critical_text: "1",
        url: "/local_chores",
        clickAction: "/local_chores",
      },
    },
  ]);
  assert.deepEqual(reminderRows(), [[id, ANNA, TODAY]]);
});

test("follows the reminder time of the settings, in the household's zone", async () => {
  task("Müll");
  writeSetting(db, "reminder_time", "18:30");
  clock.timeZone = "Europe/Vienna";
  clock.set(`${TODAY}T16:29:00Z`);
  await run();
  assert.equal(ha.sent.length, 0);
  clock.set(`${TODAY}T16:30:00Z`);
  await run();
  assert.equal(ha.sent.length, 1);
});

test("a task added for today later brings the card back at once, with everything", async () => {
  // The morning's pass finds nothing for Anna; that must not close her day.
  await run();
  const first = task("Müll");
  at("12:00");
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  task("Neu");
  at("12:01");
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  assert.deepEqual(pushes(), ["+ Müll", "-", "+ Müll, Neu"]);
  // The old card goes, the new one has a tag of its own.
  assert.equal(tags()[1], tags()[0]);
  assert.notEqual(tags()[2], tags()[0]);

  assert.deepEqual(await run(), { sent: [], retry: false });
  assert.deepEqual(reminderRows()[0], [first, ANNA, TODAY]);
});

test("the card comes back every three hours until the evening, and the next morning", async () => {
  task("Müll");
  const rang: string[] = [];
  for (let minute = 0; minute < 25 * 60; minute++) {
    clock.set(new Date(Date.parse(`${TODAY}T08:00:00Z`) + minute * 60_000).toISOString());
    if ((await run()).sent.length > 0) rang.push(clock.time());
  }
  assert.deepEqual(rang, ["08:00", "11:00", "14:00", "17:00", "20:00", "08:00"]);
  assert.equal(pushes().at(-1), "+ Überfällig: Müll");
  // Never two cards at once.
  assert.equal(pushes().filter((push) => push === "-").length, 5);
});

test("what gets done leaves the card silently, and the last one takes it along", async () => {
  const first = task("Müll");
  const second = task("Bad");
  await run();
  complete(first);
  at("08:01");
  assert.deepEqual(await run(), { sent: [], retry: false });
  await run();
  complete(second);
  at("08:02");
  await run();
  await run();
  assert.deepEqual(pushes(), ["+ Müll, Bad", "~ Bad", "-"]);
  assert.equal(ha.sent[1]?.data?.critical_text, "1");
  assert.equal(new Set(tags()).size, 1);
  assert.deepEqual(cards(), []);
});

test("an update doesn't put the repeat off", async () => {
  const id = task("Müll");
  task("Bad");
  await run();
  complete(id);
  at("10:00");
  await run();
  at("11:00");
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
});

test("a task taken back brings the card back once it is left alone", async () => {
  const id = task("Müll");
  await run();
  complete(id);
  at("09:00");
  await run();
  db.prepare("UPDATE tasks SET done_at = NULL, changed_at = ? WHERE id = ?").run(
    clock.now().toISOString(),
    id,
  );
  at("09:01");
  await run();
  assert.deepEqual(pushes(), ["+ Müll", "-"]);
  at("09:04");
  await run();
  assert.deepEqual(pushes(), ["+ Müll", "-", "+ Müll"]);
});

test("before the reminder time the card can only go", async () => {
  const id = task("Müll");
  const other = task("Bad");
  await run();
  task("Morgen", { due_on: "2027-05-11" });
  clock.set("2027-05-11T00:01:00Z");
  complete(id);
  await run();
  assert.equal(ha.sent.length, 1);
  // Tomorrow's task isn't on the card yet, so it doesn't keep it.
  complete(other);
  await run();
  await run();
  assert.deepEqual(pushes(), ["+ Müll, Bad", "-"]);
  clock.set("2027-05-11T08:00:00Z");
  await run();
  assert.equal(pushes().at(-1), "+ Morgen");
});

test("a card whose removal went out but whose successor failed comes back", async () => {
  task("Müll");
  await run();
  const { notify } = ha;
  ha.notify = async function (service, notification) {
    if (notification.message !== CLEAR) throw httpMessage(504, "Home Assistant antwortet nicht.");
    await notify.call(this, service, notification);
  };
  at("11:00");
  assert.deepEqual(await run(), { sent: [], retry: true });
  ha.notify = notify;
  at("11:10");
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  assert.deepEqual(pushes(), ["+ Müll", "-", "+ Müll"]);
});

test("unlinking or changing the phone takes the card off the old one", async () => {
  task("Bad", { assignee_id: null });
  await run();
  updateMember(db, ANNA, { notifyService: "mobile_app_new" });
  updateMember(db, BEN, { notifyService: null });
  at("08:01");
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  assert.deepEqual(
    ha.sent.slice(2).map((sent) => [sent.service, sent.message]),
    [
      ["mobile_app_anna", CLEAR],
      ["mobile_app_new", "Bad"],
      ["mobile_app_ben", CLEAR],
    ],
  );
  assert.deepEqual(cards(), [[ANNA, "mobile_app_new"]]);
});

/** A task entered through the app right now, so that it counts as just changed. */
const enter = (title: string) =>
  addTask(db, clock, oneOff({ title, dueOn: TODAY, assigneeId: ANNA })).id;

test("a task added after the reminder time is held back until it is left alone", async () => {
  at("12:00");
  enter("Neu");
  at("12:01");
  // Waiting is no failure: nothing asks for a retry in ten minutes.
  assert.deepEqual(await run(), { sent: [], retry: false });
  at("12:04");
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  assert.deepEqual(pushes(), ["+ Neu"]);
});

test("a burst of new tasks arrives as one notification", async () => {
  for (const [time, title] of [["12:00", "A"], ["12:01", "B"], ["12:02", "C"]] as const) {
    at(time);
    enter(title);
    await run();
  }
  // A alone has been left alone for three minutes, but goes out with the rest.
  for (const time of ["12:03", "12:04"]) {
    at(time);
    await run();
  }
  assert.equal(ha.sent.length, 0);
  at("12:05");
  await run();
  at("12:06");
  await run();
  assert.deepEqual(pushes(), ["+ A, B, C"]);
});

test("an edit at the reminder time delays the morning's batch, whole and once", async () => {
  task("Müll");
  const edited = task("Bad");
  task("Keller", { assignee_id: BEN });
  updateTask(db, clock, edited, { note: "Mit Essig" });
  // Ben's batch has nothing to do with it.
  assert.deepEqual(await run(), { sent: [BEN], retry: false });
  at("08:02");
  await run();
  assert.equal(ha.sent.length, 1);
  for (const time of ["08:03", "08:04"]) {
    at(time);
    await run();
  }
  assert.deepEqual(pushes().slice(1), ["+ Müll, Bad"]);
});

test("a change to a task that isn't to be announced delays nothing", async () => {
  task("Müll");
  const silent = task("Stumm", { remind: 0 });
  updateTask(db, clock, silent, { note: "Egal" });
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
});

test("a clock that was set back doesn't hold a task back", async () => {
  at("20:00");
  enter("Neu");
  at("12:00");
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
});

test("catches up when started late", async () => {
  task("Müll");
  clock.set(`${TODAY}T21:45:00Z`);
  await run();
  assert.deepEqual(pushes(), ["+ Müll"]);
});

test("does nothing without Home Assistant", async () => {
  task("Müll");
  ha.available = false;
  await run();
  assert.equal(ha.sent.length, 0);
});

test("an overdue task that was announced long ago gets a card, but not at night", async () => {
  const id = task("Alt", { due_on: YESTERDAY });
  db.prepare("INSERT INTO reminders VALUES (?, ?, ?, ?)").run(
    id,
    ANNA,
    YESTERDAY,
    `${YESTERDAY}T08:00:00Z`,
  );
  at("21:00");
  await run();
  assert.equal(ha.sent.length, 0);
  at("20:59");
  await run();
  assert.deepEqual(pushes(), ["+ Überfällig: Alt"]);
});

test("sends a task for either member to both and tracks it per member", async () => {
  const either = task("Bad", { assignee_id: null });
  const bens = task("Keller", { assignee_id: BEN });
  await run();
  assert.deepEqual(services(), ["mobile_app_anna", "mobile_app_ben"]);
  assert.deepEqual(pushes(), ["+ Bad", "+ Bad, Keller"]);
  assert.deepEqual(reminderRows(), [
    [either, ANNA, TODAY],
    [either, BEN, TODAY],
    [bens, BEN, TODAY],
  ]);
});

test("two members on one phone don't replace each other's notification", async () => {
  task("Bad", { assignee_id: null });
  db.prepare("UPDATE members SET notify_service = ?").run(PHONE[ANNA]!);
  await run();
  assert.deepEqual(
    ha.sent.map((sent) => [sent.service, sent.data?.tag]),
    [
      ["mobile_app_anna", `chores-${ANNA}-${clock.now().getTime()}`],
      ["mobile_app_anna", `chores-${BEN}-${clock.now().getTime()}`],
    ],
  );
});

test("reminds again after postponing, on the new day", async () => {
  const id = task("Fenster");
  await run();
  db.prepare("UPDATE tasks SET due_on = '2027-05-12' WHERE id = ?").run(id);
  clock.set("2027-05-11T08:00:00Z");
  await run();
  assert.deepEqual(pushes(), ["+ Fenster", "-"]);
  clock.set("2027-05-12T08:00:00Z");
  await run();
  assert.deepEqual(pushes()[2], "+ Fenster");
});

test("leaves out tasks that don't remind, are deleted, closed, undated or not due yet", async () => {
  task("Stumm", { remind: 0 });
  task("Gelöscht", { deleted_at: `${TODAY}T07:00:00Z` });
  task("Erledigt", { done_at: `${TODAY}T07:00:00Z` });
  task("Irgendwann", { due_on: null });
  task("Morgen", { due_on: "2027-05-11" });
  await run();
  assert.equal(ha.sent.length, 0);
});

test("skips members without a phone or with a broken link", async () => {
  task("Bad", { assignee_id: null });
  db.prepare("UPDATE members SET notify_service = NULL WHERE id = ?").run(ANNA);
  db.prepare("UPDATE members SET notify_broken = 1 WHERE id = ?").run(BEN);
  await run();
  assert.equal(ha.sent.length, 0);
});

test("marks the link broken when Home Assistant doesn't know the phone", async () => {
  const id = task("Bad", { assignee_id: null });
  ha.failing[PHONE[ANNA]!] = new UnknownPhoneError();
  assert.deepEqual(await run(), { sent: [BEN], retry: false });
  assert.equal(broken(ANNA), 1);
  assert.equal(broken(BEN), 0);
  assert.deepEqual(reminderRows(), [[id, BEN, TODAY]]);
});

test("a phone linked later in the day gets what is due by then", async () => {
  // The day of installation: the first pass finds neither members nor phones.
  db = openDb(":memory:");
  await run();
  setUpMembers(db, { names: ["Anna", "Ben"] });
  task("Bad", { assignee_id: null });
  await run();
  assert.equal(ha.sent.length, 0);

  clock.set(`${TODAY}T12:00:00Z`);
  updateMember(db, ANNA, { notifyService: PHONE[ANNA]! });
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  updateMember(db, BEN, { notifyService: PHONE[BEN]! });
  assert.deepEqual(await run(), { sent: [BEN], retry: false });
  assert.deepEqual(await run(), { sent: [], retry: false });
});

test("a broken link that is mended later in the day still gets the reminder", async () => {
  task("Müll");
  ha.failing[PHONE[ANNA]!] = new UnknownPhoneError();
  await run();
  await run();
  updateMember(db, ANNA, { notifyService: "mobile_app_new" });
  await run();
  assert.deepEqual(services(), ["mobile_app_new"]);
});

test("one member's failed push doesn't hold up a phone the other links meanwhile", async () => {
  task("Bad", { assignee_id: null });
  updateMember(db, BEN, { notifyService: null });
  ha.failing[PHONE[ANNA]!] = httpMessage(504, "Home Assistant antwortet nicht.");
  await run();
  updateMember(db, BEN, { notifyService: PHONE[BEN]! });
  clock.set(`${TODAY}T08:01:00Z`);
  assert.deepEqual(await run(), { sent: [BEN], retry: true });
});

test("uses the phone a member linked while the other's push was under way", async () => {
  task("Bad", { assignee_id: null });
  const { notify } = ha;
  ha.notify = async function (service, notification) {
    await notify.call(this, service, notification);
    db.prepare("UPDATE members SET notify_service = 'mobile_app_new' WHERE id = ?").run(BEN);
  };
  await run();
  assert.deepEqual(services(), ["mobile_app_anna", "mobile_app_new"]);
});

test("retries a failed push after ten minutes, only for the member it failed for", async () => {
  const id = task("Bad", { assignee_id: null });
  ha.failing[PHONE[ANNA]!] = httpMessage(504, "Home Assistant antwortet nicht.");
  assert.deepEqual(await run(), { sent: [BEN], retry: true });
  assert.equal(broken(ANNA), 0);
  assert.deepEqual(reminderRows(), [[id, BEN, TODAY]]);

  ha.failing = {};
  clock.set(`${TODAY}T08:09:00Z`);
  // Anna's wait doesn't hold up what is new for Ben.
  task("Neu", { assignee_id: BEN });
  assert.deepEqual(await run(), { sent: [BEN], retry: true });

  clock.set(`${TODAY}T08:10:00Z`);
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  assert.deepEqual(
    ha.sent.filter((sent) => sent.message !== CLEAR).map((sent) => sent.service),
    ["mobile_app_ben", "mobile_app_ben", "mobile_app_anna"],
  );
});

test("doesn't push again when what was sent can't be recorded", async () => {
  const either = task("Bad", { assignee_id: null });
  db.exec("CREATE TRIGGER full BEFORE INSERT ON reminders BEGIN SELECT RAISE(ABORT, 'full'); END");
  // As long as it lasts; Ben gets his all the same.
  await assert.rejects(run(), /full/);
  await assert.rejects(run(), /full/);
  await assert.rejects(run(), /full/);
  at("10:59");
  await assert.rejects(run(), /full/);
  assert.deepEqual(services(), ["mobile_app_anna", "mobile_app_ben"]);

  // Made up for as soon as it works again, so that a restart doesn't repeat it.
  db.exec("DROP TRIGGER full");
  assert.deepEqual(await run(), { sent: [], retry: false });
  assert.deepEqual(reminderRows(), [
    [either, ANNA, TODAY],
    [either, BEN, TODAY],
  ]);
});

test("a restart repeats nothing and goes on with who is still waiting", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chores-reminders-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, "chores.db");
  // A file this time: what the process remembers has to be gone, the rows not.
  db.exec(`VACUUM INTO '${path}'`);
  db = openDb(path);
  task("Bad", { assignee_id: null });
  ha.failing[PHONE[ANNA]!] = httpMessage(504, "Home Assistant antwortet nicht.");
  await run();
  db.close();

  db = openDb(path);
  t.after(() => db.close());
  ha.failing = {};
  assert.deepEqual(await run(), { sent: [ANNA], retry: false });
  assert.deepEqual(services(), ["mobile_app_ben", "mobile_app_anna"]);
});

test("a push answered after midnight leaves the next day's tasks for the next day", async () => {
  task("Heute");
  task("Morgen", { due_on: "2027-05-11" });
  const { notify } = ha;
  ha.notify = async function (service, notification) {
    await notify.call(this, service, notification);
    clock.set("2027-05-11T00:00:05Z");
  };
  clock.set(`${TODAY}T23:59:55Z`);
  await run();
  ha.notify = notify;
  clock.set("2027-05-11T08:00:00Z");
  await run();
  assert.deepEqual(pushes(), ["+ Heute", "-", "+ Überfällig: Heute\nHeute: Morgen"]);
});

test("words overdue tasks before those due today and counts them all", async () => {
  task("Müll");
  task("Bad");
  task("A", { due_on: "2027-05-08" });
  task("B", { due_on: YESTERDAY });
  // Doesn't remind, so it isn't on the card.
  task("Stumm", { due_on: YESTERDAY, remind: 0 });
  await run();
  assert.deepEqual(pushes(), ["+ Überfällig: A, B\nHeute: Müll, Bad"]);
  assert.equal(ha.sent[0]?.data?.critical_text, "4");
});

test("lists at most four titles", async () => {
  for (let n = 1; n <= 4; n++) task(`T${n}`);
  for (let n = 1; n <= 7; n++) task(`B${n}`, { assignee_id: BEN });
  await run();
  assert.deepEqual(pushes(), ["+ T1, T2, T3, T4", "+ B1, B2, B3, B4 und 3 weitere"]);
});

test("leaves the tap target out when the panel is unknown", async () => {
  task("Müll");
  ha.panel = null;
  await run();
  assert.equal(ha.sent.length, 1);
  assert.ok(!("url" in ha.sent[0]!.data!) && !("clickAction" in ha.sent[0]!.data!));
});

test("sends a test notification and thereby mends a broken link", async () => {
  db.prepare("UPDATE members SET notify_broken = 1 WHERE id = ?").run(ANNA);
  await sendTestNotification(db, ha, clock, ANNA);
  assert.equal(ha.sent[0]?.title, "Test");
  assert.equal(ha.sent[0]?.data?.live_update, true);
  assert.match(String(ha.sent[0]?.data?.tag), /^chores-test-\d+$/);
  assert.equal(ha.sent[0]?.data?.url, "/local_chores");
  assert.equal(broken(ANNA), 0);
});

test("says why a test notification can't be sent", async () => {
  const status = (expected: number, text = /./) => (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, expected);
    assert.match(err.payload.error, text);
    return true;
  };
  await assert.rejects(sendTestNotification(db, ha, clock, 99), status(404));

  ha.failing[PHONE[ANNA]!] = httpMessage(504, "Home Assistant antwortet nicht.");
  await assert.rejects(sendTestNotification(db, ha, clock, ANNA), status(504));
  assert.equal(broken(ANNA), 0);

  ha.failing[PHONE[ANNA]!] = new UnknownPhoneError();
  await assert.rejects(sendTestNotification(db, ha, clock, ANNA), UnknownPhoneError);
  assert.equal(broken(ANNA), 1);

  db.prepare("UPDATE members SET notify_service = NULL WHERE id = ?").run(BEN);
  await assert.rejects(sendTestNotification(db, ha, clock, BEN), status(422, /Ben/));
});

/** Lets everything that is waiting on a promise run. */
const settle = () => new Promise<void>((done) => setImmediate(done));

test("passes every minute without overlapping, survives errors and stops", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  task("Müll");
  let passes = 0;
  let release = (): void => {};
  ha.notify = async () => {
    passes++;
    await new Promise<void>((done) => (release = done));
  };
  const reminders = startReminders(db, ha, clock);
  assert.equal(passes, 0);
  t.mock.timers.tick(5_000);
  await settle();
  assert.equal(passes, 1);
  t.mock.timers.tick(300_000);
  await settle();
  assert.equal(passes, 1);

  // Recording what was sent fails, so the pass ends in an error.
  db.exec("ALTER TABLE reminders RENAME TO gone");
  release();
  await settle();
  db.exec("ALTER TABLE gone RENAME TO reminders");
  t.mock.timers.tick(60_000);
  await settle();

  assert.equal(passes, 1);
  assert.equal(reminderRows().length, 1);

  reminders.stop();
  task("Neu");
  t.mock.timers.tick(120_000);
  await settle();
  assert.equal(passes, 1);
});

test("stopping waits for the push under way to be recorded and starts no other", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const id = task("Bad", { assignee_id: null });
  let release = (): void => {};
  let pushes = 0;
  ha.notify = async () => {
    pushes++;
    await new Promise<void>((done) => (release = done));
  };
  const reminders = startReminders(db, ha, clock);
  t.mock.timers.tick(5_000);
  await settle();

  let stopped = false;
  const stop = Promise.resolve(reminders.stop()).then(() => (stopped = true));
  await settle();
  assert.equal(stopped, false);
  release();
  await stop;
  assert.equal(pushes, 1);
  assert.deepEqual(reminderRows(), [[id, ANNA, TODAY]]);
});

test("takes the time zone from Home Assistant when none is set", async (t) => {
  const before = process.env.TZ;
  t.after(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
  delete process.env.TZ;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const unset = systemClock();
  const reminders = startReminders(db, ha, unset);
  t.mock.timers.tick(5_000);
  await settle();
  assert.equal(unset.timeZone, undefined);
  // Home Assistant is up by now.
  ha.zone = "Europe/Vienna";
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(unset.timeZone, "Europe/Vienna");
  reminders.stop();

  process.env.TZ = "UTC";
  const set = systemClock();
  const others = startReminders(db, ha, set);
  t.mock.timers.tick(5_000);
  await settle();
  assert.equal(set.timeZone, undefined);
  others.stop();
});
