// The rules of SPEC "Falling due" as they end up in the database. The date
// arithmetic itself is tested in `shared/schedule.test.ts`.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import type { Task, TaskInput } from "../shared/api.ts";
import { fixedClock } from "./clock.ts";
import { addTask, household, oneOff, refusal, taskInput } from "./fixtures.ts";
import { historyPage } from "./history.ts";
import {
  completeTask,
  createTask,
  deleteTask,
  listTasks,
  postponeTask,
  restoreTask,
  skipTask,
  undoCompletion,
  updateTask,
} from "./tasks.ts";

/** Monday, 10 May 2027. */
const clock = fixedClock("2027-05-10T08:00:00Z");

function get(db: DatabaseSync, id: number): Task | undefined {
  return listTasks(db).find((task) => task.id === id);
}

test("a new task comes back as it was entered, its title trimmed", () => {
  const { db, anna } = household();
  const input = taskInput({
    title: "  Filter  ",
    note: "Unten links",
    roomId: 1,
    visibility: "personal",
    assigneeId: anna,
    remind: false,
  });
  const { id, createdAt, lastDone, lastEntryId, anchorOn, scheduledOn, ...rest } = addTask(db, clock, input);
  assert.deepEqual(rest, { ...input, title: "Filter" });
  assert.deepEqual([lastEntryId, anchorOn, scheduledOn], [null, "2027-05-10", "2027-05-10"]);
  assert.equal(createdAt, "2027-05-10T08:00:00.000Z");
  assert.equal(lastDone, null);
});

test("a one-off task never stores a recurrence", () => {
  const { db } = household();
  const task = addTask(db, clock, taskInput({ kind: "one_off" }));
  assert.deepEqual([task.interval, task.schedule, task.dueOn], [null, null, "2027-05-10"]);
});

test("names every field that is wrong", () => {
  const { db } = household();
  const cases: [Partial<Record<keyof TaskInput, unknown>>, keyof TaskInput][] = [
    [{ title: "  " }, "title"],
    [{ title: "x".repeat(121) }, "title"],
    [{ note: "x".repeat(2001) }, "note"],
    [{ roomId: 99 }, "roomId"],
    [{ roomId: {} }, "roomId"],
    [{ kind: "weekly" }, "kind"],
    [{ interval: null }, "interval"],
    [{ interval: { count: 0, unit: "day" } }, "interval"],
    [{ interval: { count: 1.5, unit: "day" } }, "interval"],
    [{ interval: { count: 366, unit: "day" } }, "interval"],
    [{ interval: { count: 1, unit: "hour" } }, "interval"],
    [{ schedule: null }, "schedule"],
    [{ dueOn: null }, "dueOn"],
    [{ dueOn: "2027-02-30" }, "dueOn"],
    [{ dueOn: "9999-12-31" }, "dueOn"],
    [{ visibility: "secret" }, "visibility"],
    [{ visibility: "personal" }, "assigneeId"],
    [{ assigneeId: 99 }, "assigneeId"],
    [{ remind: "no" }, "remind"],
  ];
  for (const [change, field] of cases) {
    const input = { ...taskInput(), ...change } as TaskInput;
    const refused = refusal(() => createTask(db, clock, input));
    assert.equal(refused.status, 422);
    assert.deepEqual(Object.keys(refused.fields!), [field], JSON.stringify(change));
  }
  assert.deepEqual(listTasks(db), []);
});

test("lists by due date, then title, undated tasks last", () => {
  const { db } = household();
  createTask(db, clock, oneOff({ title: "Irgendwann" }));
  createTask(db, clock, taskInput({ title: "Zimmer" }));
  createTask(db, clock, taskInput({ title: "Übertöpfe" }));
  createTask(db, clock, taskInput({ title: "Früher", dueOn: "2027-05-01" }));
  assert.deepEqual(
    listTasks(db).map((task) => task.title),
    ["Früher", "Übertöpfe", "Zimmer", "Irgendwann"],
  );
});

test("completing moves the task one interval past the day it was done", () => {
  const { db, ben } = household();
  const { id } = addTask(db, clock, taskInput({ dueOn: "2027-05-03" }));
  const done = completeTask(db, clock, id, {
    memberId: ben,
    dueOn: "2027-05-03",
    doneOn: "2027-05-09",
  });
  assert.deepEqual([done.kind, done.doneOn, done.memberId, done.undoable], ["done", "2027-05-09", ben, true]);
  assert.equal(get(db, id)!.dueOn, "2027-05-16");
  assert.deepEqual(get(db, id)!.lastDone, {
    completionId: done.id,
    kind: "done",
    doneOn: "2027-05-09",
    memberId: ben,
  });
});

test("the second phone can't complete the next occurrence as well", () => {
  const { db, anna, ben } = household();
  const { id } = addTask(db, clock);
  completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  const again = { memberId: ben, dueOn: "2027-05-10" };
  assert.equal(refusal(() => completeTask(db, clock, id, again)).status, 409);
  assert.equal(refusal(() => skipTask(db, clock, id, again)).status, 409);
  assert.equal(
    refusal(() => postponeTask(db, clock, id, { dueOn: "2027-05-10", to: "2027-05-12" })).status,
    409,
  );
  assert.equal(historyPage(db).entries.length, 1);
});

test("the second phone is refused also when the due date stayed where it was", () => {
  const { db, anna, ben } = household();
  const { id } = addTask(db, clock, taskInput({ interval: { count: 1, unit: "day" } }));
  // Both phones show the task due today and record that it was done yesterday.
  const shown = { dueOn: "2027-05-10", lastEntryId: null };
  const yesterday = { ...shown, doneOn: "2027-05-09" };
  const first = completeTask(db, clock, id, { memberId: anna, ...yesterday });
  assert.equal(get(db, id)!.dueOn, "2027-05-10");

  const late = { memberId: ben, ...yesterday };
  assert.equal(refusal(() => completeTask(db, clock, id, late)).status, 409);
  assert.equal(refusal(() => skipTask(db, clock, id, late)).status, 409);
  const postpone = { ...shown, to: "2027-05-12" };
  assert.equal(refusal(() => postponeTask(db, clock, id, postpone)).status, 409);
  assert.deepEqual(historyPage(db).entries.map((entry) => entry.id), [first.id]);
  assert.equal(get(db, id)!.dueOn, "2027-05-10");

  // Having seen Anna's entry, Ben can go on; so can a page that doesn't send it.
  assert.equal(get(db, id)!.lastEntryId, first.id);
  postponeTask(db, clock, id, { ...postpone, lastEntryId: first.id });
  completeTask(db, clock, id, { memberId: ben, dueOn: "2027-05-12" });
  assert.equal(historyPage(db).entries.length, 2);
});

test("a task names its latest entry, also a skipped one, and its anchor", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ schedule: "fixed" }));
  const done = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  const skipped = skipTask(db, clock, id, { memberId: anna, dueOn: "2027-05-17" });
  const task = get(db, id)!;
  assert.deepEqual([task.lastEntryId, task.lastDone!.completionId], [skipped.id, done.id]);
  assert.deepEqual([task.dueOn, task.anchorOn], ["2027-05-24", "2027-05-10"]);
  undoCompletion(db, clock, skipped.id);
  assert.equal(get(db, id)!.lastEntryId, done.id);

  assert.equal(addTask(db, clock, oneOff({ dueOn: "2027-05-12" })).anchorOn, null);
});

test("a one-off task closes when done, and a second phone gets a 409", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, oneOff());
  completeTask(db, clock, id, { memberId: anna, dueOn: null });
  assert.equal(get(db, id), undefined);
  assert.equal(
    refusal(() => completeTask(db, clock, id, { memberId: anna, dueOn: null })).status,
    409,
  );
  // It is done, not gone: the other phone has to be told the difference.
  for (const act of [
    () => updateTask(db, clock, id, { title: "Regal" }),
    () => deleteTask(db, clock, id),
    () => restoreTask(db, clock, id),
  ]) {
    const { status, error } = refusal(act);
    assert.deepEqual([status, error], [409, "Das hat gerade schon jemand erledigt."]);
  }
  assert.equal(refusal(() => updateTask(db, clock, 99, { title: "Regal" })).status, 404);
  assert.equal(refusal(() => deleteTask(db, clock, 99)).status, 404);
});

test("a day before the year 2000 is not taken as the day it was done", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  const done = (doneOn: string) =>
    completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10", doneOn });
  assert.equal(refusal(() => done("1999-12-31")).status, 422);
  assert.equal(done("2000-01-01").doneOn, "2000-01-01");
});

test("a fixed task pulled forward and done doesn't come back for the same date", () => {
  const { db, anna } = household();
  const monthly = taskInput({
    schedule: "fixed",
    interval: { count: 1, unit: "month" },
    dueOn: "2027-05-31",
  });
  const { id } = addTask(db, clock, monthly);
  const days = () => [get(db, id)!.dueOn, get(db, id)!.scheduledOn];
  postponeTask(db, clock, id, { dueOn: "2027-05-31", to: "2027-05-10" });
  assert.deepEqual(days(), ["2027-05-10", "2027-05-31"]);

  const done = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  assert.deepEqual(days(), ["2027-06-30", "2027-06-30"]);
  undoCompletion(db, clock, done.id);
  assert.deepEqual(days(), ["2027-05-10", "2027-05-31"]);

  // An edit that doesn't restart the schedule keeps the day; skipping counts from it too.
  updateTask(db, clock, id, { title: "Filter" });
  assert.deepEqual(days(), ["2027-05-10", "2027-05-31"]);
  skipTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  assert.deepEqual(days(), ["2027-06-30", "2027-06-30"]);
});

test("only taking a postponement back may lead to a day that has passed", () => {
  const { db } = household();
  const { id } = addTask(db, clock, taskInput({ dueOn: "2027-05-07", schedule: "fixed" }));
  postponeTask(db, clock, id, { dueOn: "2027-05-07", to: "2027-05-11" });
  const back = { dueOn: "2027-05-11", to: "2027-05-07" };
  assert.equal(refusal(() => postponeTask(db, clock, id, back)).status, 422);
  postponeTask(db, clock, id, { ...back, undo: true });
  assert.deepEqual([get(db, id)!.dueOn, get(db, id)!.scheduledOn], ["2027-05-07", "2027-05-07"]);
  // Somebody has moved it since: nothing to take back any more.
  assert.equal(refusal(() => postponeTask(db, clock, id, { ...back, undo: true })).status, 409);
});

test("the scheduled day follows the due date after a restart and for a one-off task", () => {
  const { db, anna } = household();
  const days = (id: number) => [get(db, id)!.dueOn, get(db, id)!.scheduledOn];
  const { id } = addTask(db, clock, taskInput({ schedule: "fixed" }));
  postponeTask(db, clock, id, { dueOn: "2027-05-10", to: "2027-05-13" });
  updateTask(db, clock, id, { interval: { count: 2, unit: "week" } });
  assert.deepEqual(days(id), ["2027-05-13", "2027-05-13"]);

  const shelf = addTask(db, clock, oneOff());
  postponeTask(db, clock, shelf.id, { dueOn: null, to: "2027-05-12" });
  assert.deepEqual(days(shelf.id), ["2027-05-12", "2027-05-12"]);
  undoCompletion(db, clock, completeTask(db, clock, shelf.id, { memberId: anna, dueOn: "2027-05-12" }).id);
  assert.deepEqual(days(shelf.id), ["2027-05-12", "2027-05-12"]);

  // Turned into a one-off task after a postponed occurrence was done.
  postponeTask(db, clock, id, { dueOn: "2027-05-13", to: "2027-05-14" });
  const done = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-14", doneOn: "2027-05-10" });
  updateTask(db, clock, id, { kind: "one_off" });
  undoCompletion(db, clock, done.id);
  assert.deepEqual(days(id), ["2027-05-14", "2027-05-14"]);
});

test("refuses an unknown member and a day in the future", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  const dueOn = "2027-05-10";
  for (const memberId of [99, undefined, "1"]) {
    const input = { memberId, dueOn } as never;
    assert.equal(refusal(() => completeTask(db, clock, id, input)).status, 422);
  }
  for (const doneOn of ["2027-05-11", "gestern"]) {
    const input = { memberId: anna, dueOn, doneOn };
    assert.equal(refusal(() => completeTask(db, clock, id, input)).status, 422);
  }
  assert.equal(get(db, id)!.dueOn, dueOn);
});

test("skipping moves on from today but doesn't count as done", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ dueOn: "2027-05-03" }));
  const skipped = skipTask(db, clock, id, { memberId: anna, dueOn: "2027-05-03" });
  assert.deepEqual([skipped.kind, skipped.doneOn], ["skipped", "2027-05-10"]);
  assert.equal(get(db, id)!.dueOn, "2027-05-17");
  assert.equal(get(db, id)!.lastDone, null);

  const shelf = addTask(db, clock, oneOff());
  assert.equal(
    refusal(() => skipTask(db, clock, shelf.id, { memberId: anna, dueOn: null })).status,
    422,
  );
});

test("skipping ahead of time never brings a task forward", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ dueOn: "2027-06-07" }));
  const skip = () => skipTask(db, clock, id, { memberId: anna, dueOn: get(db, id)!.dueOn });
  // Recorded on the day it was skipped, but counted from the day it was due.
  assert.equal(skip().doneOn, "2027-05-10");
  assert.equal(get(db, id)!.dueOn, "2027-06-14");
  skip();
  assert.equal(get(db, id)!.dueOn, "2027-06-21");

  const fixed = addTask(db, clock, taskInput({ schedule: "fixed", dueOn: "2027-06-07" }));
  skipTask(db, clock, fixed.id, { memberId: anna, dueOn: "2027-06-07" });
  assert.equal(get(db, fixed.id)!.dueOn, "2027-06-14");
});

test("a postponed fixed task returns to its grid, even after its title was edited", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ schedule: "fixed" }));
  postponeTask(db, clock, id, { dueOn: "2027-05-10", to: "2027-05-13" });
  assert.equal(get(db, id)!.dueOn, "2027-05-13");
  updateTask(db, clock, id, taskInput({ schedule: "fixed", dueOn: "2027-05-13", title: "Bad" }));
  completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-13" });
  assert.equal(get(db, id)!.dueOn, "2027-05-17");
});

test("editing the due date restarts the grid from there", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ schedule: "fixed" }));
  updateTask(db, clock, id, taskInput({ schedule: "fixed", dueOn: "2027-05-12" }));
  completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-12" });
  assert.equal(get(db, id)!.dueOn, "2027-05-19");
});

test("changing only the interval of a postponed task restarts the grid too", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ schedule: "fixed" }));
  postponeTask(db, clock, id, { dueOn: "2027-05-10", to: "2027-05-13" });
  const interval = { count: 2, unit: "week" } as const;
  updateTask(db, clock, id, taskInput({ schedule: "fixed", dueOn: "2027-05-13", interval }));
  completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-13" });
  assert.equal(get(db, id)!.dueOn, "2027-05-27");
});

test("saving a new title leaves alone what the other phone did meanwhile", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ schedule: "fixed" }));
  completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  updateTask(db, clock, id, { title: "Bad" });
  const task = get(db, id)!;
  assert.deepEqual([task.title, task.dueOn, task.anchorOn], ["Bad", "2027-05-17", "2027-05-10"]);
  assert.equal(historyPage(db).entries[0]!.undoable, true);

  updateTask(db, clock, id, { note: "Mit Essig" });
  updateTask(db, clock, id, { title: "Bad putzen" });
  assert.deepEqual([get(db, id)!.title, get(db, id)!.note], ["Bad putzen", "Mit Essig"]);
});

test("every write to a task notes when it was changed", () => {
  const { db, anna } = household();
  const own = fixedClock("2027-05-10T08:00:00Z");
  const { id } = addTask(db, own, taskInput({ schedule: "fixed" }));
  const changedAt = () =>
    (db.prepare("SELECT changed_at AS at FROM tasks WHERE id = ?").get(id) as { at: string }).at;
  assert.equal(changedAt(), "2027-05-10T08:00:00.000Z");

  const close = (act: typeof completeTask) =>
    act(db, own, id, { memberId: anna, dueOn: get(db, id)!.dueOn }).id;
  let last = 0;
  const writes: Record<string, () => unknown> = {
    edit: () => updateTask(db, own, id, { title: "Bad" }),
    postpone: () => postponeTask(db, own, id, { dueOn: "2027-05-10", to: "2027-05-11" }),
    complete: () => (last = close(completeTask)),
    undo: () => undoCompletion(db, own, last),
    skip: () => close(skipTask),
    delete: () => deleteTask(db, own, id),
    restore: () => restoreTask(db, own, id),
    turnIntoOneOff: () => updateTask(db, own, id, { kind: "one_off" }),
    close: () => close(completeTask),
  };
  for (const [index, [name, write]] of Object.entries(writes).entries()) {
    const at = `2027-05-10T09:0${index}:00.000Z`;
    own.set(at);
    write();
    assert.equal(changedAt(), at, name);
  }
});

test("changing nothing changes nothing", () => {
  const { db } = household();
  const { id } = addTask(db, clock, taskInput({ schedule: "fixed" }));
  postponeTask(db, clock, id, { dueOn: "2027-05-10", to: "2027-05-13" });
  const before = get(db, id);
  updateTask(db, clock, id, {});
  updateTask(db, clock, id, { id: 99, done_at: "x", baseDueOn: null } as never);
  assert.deepEqual(get(db, id), before);
});

test("a change is checked together with the rest of the task", () => {
  const { db, anna } = household();
  const shelf = addTask(db, clock, oneOff());
  const wrong = (id: number, change: Partial<TaskInput>) => {
    const { status, fields } = refusal(() => updateTask(db, clock, id, change));
    assert.equal(status, 422);
    return Object.keys(fields!);
  };
  assert.deepEqual(wrong(shelf.id, { kind: "recurring" }), ["interval", "schedule", "dueOn"]);
  assert.deepEqual(wrong(shelf.id, { visibility: "personal" }), ["assigneeId"]);
  assert.deepEqual(wrong(shelf.id, { title: " " }), ["title"]);
  const mine = addTask(db, clock, taskInput({ visibility: "personal", assigneeId: anna }));
  assert.deepEqual(wrong(mine.id, { assigneeId: null }), ["assigneeId"]);
  assert.deepEqual(wrong(mine.id, { dueOn: null }), ["dueOn"]);

  // The recurrence goes with the kind, without being named.
  updateTask(db, clock, mine.id, { kind: "one_off" });
  const { interval, schedule, dueOn } = get(db, mine.id)!;
  assert.deepEqual([interval, schedule, dueOn], [null, null, "2027-05-10"]);
});

test("a task can change its kind", () => {
  const { db } = household();
  const { id } = addTask(db, clock, oneOff());
  updateTask(db, clock, id, taskInput());
  assert.equal(get(db, id)!.kind, "recurring");
  updateTask(db, clock, id, oneOff());
  assert.deepEqual([get(db, id)!.kind, get(db, id)!.interval], ["one_off", null]);
});

test("postponing takes today or later, also for a task without a date", () => {
  const { db } = household();
  const { id } = addTask(db, clock, oneOff());
  for (const to of ["2027-05-09", "2027-13-01", "9999-12-31", undefined]) {
    const refused = refusal(() => postponeTask(db, clock, id, { dueOn: null, to } as never));
    assert.equal(refused.status, 422);
    assert.ok(refused.fields?.to);
  }
  postponeTask(db, clock, id, { dueOn: null, to: "2027-05-10" });
  assert.equal(get(db, id)!.dueOn, "2027-05-10");
});

test("undo restores the due date, one entry at a time from the latest", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, taskInput({ dueOn: "2027-05-03" }));
  const first = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-03" });
  const second = skipTask(db, clock, id, { memberId: anna, dueOn: "2027-05-17" });

  assert.equal(refusal(() => undoCompletion(db, clock, first.id)).status, 409);
  undoCompletion(db, clock, second.id);
  assert.equal(get(db, id)!.dueOn, "2027-05-17");
  undoCompletion(db, clock, first.id);
  assert.equal(get(db, id)!.dueOn, "2027-05-03");
  assert.equal(get(db, id)!.lastDone, null);
  assert.equal(refusal(() => undoCompletion(db, clock, first.id)).status, 409);
});

test("undo opens a closed one-off task again", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, oneOff());
  undoCompletion(db, clock, completeTask(db, clock, id, { memberId: anna, dueOn: null }).id);
  assert.equal(get(db, id)!.dueOn, null);
});

test("undo is refused once the due date has changed since", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  const done = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  const undoable = () => historyPage(db).entries[0]!.undoable;
  const refused = () => {
    assert.equal(undoable(), false);
    const { status, error } = refusal(() => undoCompletion(db, clock, done.id));
    assert.equal(status, 409);
    assert.match(error, /seitdem geändert/);
  };

  postponeTask(db, clock, id, { dueOn: "2027-05-17", to: "2027-05-20" });
  refused();
  updateTask(db, clock, id, taskInput({ dueOn: "2027-05-19" }));
  refused();
  assert.equal(get(db, id)!.dueOn, "2027-05-19");

  // Back as the completion left it, and a new title doesn't matter.
  updateTask(db, clock, id, taskInput({ dueOn: "2027-05-17", title: "Bad" }));
  assert.equal(undoable(), true);
  undoCompletion(db, clock, done.id);
  assert.equal(get(db, id)!.dueOn, "2027-05-10");
});

test("undo is refused after a recurring task became a one-off without a date", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  const done = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  updateTask(db, clock, id, oneOff());
  assert.equal(refusal(() => undoCompletion(db, clock, done.id)).status, 409);

  // Closing it is a new entry, which can be taken back.
  const closed = completeTask(db, clock, id, { memberId: anna, dueOn: null });
  assert.equal(closed.undoable, true);
  undoCompletion(db, clock, closed.id);
  assert.equal(get(db, id)!.dueOn, null);
});

test("undo keeps the date of a one-off task", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock, oneOff({ dueOn: "2027-05-12" }));
  const done = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-12" });
  assert.equal(done.undoable, true);
  undoCompletion(db, clock, done.id);
  assert.equal(get(db, id)!.dueOn, "2027-05-12");
});

test("a deleted task is gone until it is restored", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  const done = completeTask(db, clock, id, { memberId: anna, dueOn: "2027-05-10" });
  deleteTask(db, clock, id);
  assert.deepEqual(listTasks(db), []);
  const input = { memberId: anna, dueOn: "2027-05-17" };
  assert.equal(refusal(() => completeTask(db, clock, id, input)).status, 404);
  assert.equal(refusal(() => updateTask(db, clock, id, taskInput())).status, 404);
  assert.equal(refusal(() => undoCompletion(db, clock, done.id)).status, 409);
  restoreTask(db, clock, id);
  assert.equal(get(db, id)!.dueOn, "2027-05-17");
  assert.equal(refusal(() => restoreTask(db, clock, 99)).status, 404);
});

test("skipping ahead for centuries ends in a refusal, not in an endless search", () => {
  const interval = { count: 365, unit: "year" } as const;
  for (const schedule of ["fixed", "after_completion"] as const) {
    const { db, anna } = household();
    const { id } = addTask(db, clock, taskInput({ schedule, interval }));
    const skip = () => skipTask(db, clock, id, { memberId: anna, dueOn: get(db, id)!.dueOn });
    for (let i = 0; i < 3; i++) skip();
    assert.equal(get(db, id)!.dueOn, "3122-05-10");
    assert.equal(refusal(skip).status, 422);
    // The refusal leaves no history entry behind.
    assert.equal(historyPage(db).entries.length, 3);
  }
});

test("the refusal says what the other phone did", () => {
  const { db, anna, ben } = household();
  const seen = { memberId: ben, dueOn: "2027-05-10", lastEntryId: null };

  // Anna was faster and did it.
  const done = addTask(db, clock);
  completeTask(db, clock, done.id, { ...seen, memberId: anna });
  assert.equal(
    refusal(() => completeTask(db, clock, done.id, seen)).error,
    "Das hat gerade schon jemand erledigt.",
  );

  // Anna skipped it.
  const skipped = addTask(db, clock);
  skipTask(db, clock, skipped.id, { ...seen, memberId: anna });
  assert.equal(
    refusal(() => completeTask(db, clock, skipped.id, seen)).error,
    "Das wurde gerade schon übersprungen.",
  );

  // Anna postponed it: nothing was done, so nothing may claim that.
  const moved = addTask(db, clock);
  postponeTask(db, clock, moved.id, { dueOn: "2027-05-10", lastEntryId: null, to: "2027-05-12" });
  assert.equal(
    refusal(() => completeTask(db, clock, moved.id, seen)).error,
    "Die Aufgabe wurde gerade geändert. Schau noch einmal drauf.",
  );

  // A one-off task that is closed was done, whatever else is known.
  const once = addTask(db, clock, oneOff());
  completeTask(db, clock, once.id, { memberId: anna, dueOn: null, lastEntryId: null });
  assert.equal(
    refusal(() => postponeTask(db, clock, once.id, { dueOn: null, to: "2027-05-12" })).error,
    "Das hat gerade schon jemand erledigt.",
  );
});
