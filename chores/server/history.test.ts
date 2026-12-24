import { strict as assert } from "node:assert";
import { test } from "node:test";
import { fixedClock } from "./clock.ts";
import { addTask, household, oneOff, refusal } from "./fixtures.ts";
import { historyPage, taskHistory } from "./history.ts";
import { completeTask, deleteTask, listTasks, restoreTask, skipTask } from "./tasks.ts";

const clock = fixedClock("2027-05-10T08:00:00Z");

/** Completes the task's open occurrence, whatever its date. */
function complete(db: Parameters<typeof listTasks>[0], id: number, memberId: number): number {
  const { dueOn } = listTasks(db).find((task) => task.id === id)!;
  return completeTask(db, clock, id, { memberId, dueOn }).id;
}

test("lists the newest entry first and only offers to undo a task's latest", () => {
  const { db, anna, ben } = household();
  const bath = addTask(db, clock);
  const shelf = addTask(db, clock, oneOff());
  const first = complete(db, bath.id, anna);
  const second = complete(db, shelf.id, anna);
  const { dueOn } = listTasks(db)[0]!;
  const third = skipTask(db, clock, bath.id, { memberId: ben, dueOn }).id;

  const { entries, next } = historyPage(db);
  assert.deepEqual(
    entries.map((e) => [e.id, e.taskTitle, e.kind, e.memberId, e.undoable]),
    [
      [third, "Bad putzen", "skipped", ben, true],
      [second, "Regal aufhängen", "done", anna, true],
      [first, "Bad putzen", "done", anna, false],
    ],
  );
  assert.equal(next, null);
  assert.deepEqual(taskHistory(db, bath.id).map((e) => e.id), [third, first]);
});

test("keeps the entries of a deleted task, without undo", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  complete(db, id, anna);
  deleteTask(db, clock, id);
  const [entry] = historyPage(db).entries;
  assert.deepEqual([entry!.taskDeleted, entry!.undoable], [true, false]);
  assert.equal(taskHistory(db, id).length, 1);
  restoreTask(db, clock, id);
  assert.equal(historyPage(db).entries[0]!.undoable, true);
});

test("pages through the whole history without gaps or repeats", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  const ids = Array.from({ length: 6 }, () => complete(db, id, anna)).reverse();

  const seen: number[] = [];
  let before: number | undefined;
  for (;;) {
    const page = historyPage(db, { before, limit: 3 });
    seen.push(...page.entries.map((e) => e.id));
    if (page.next === null) break;
    before = page.next;
  }
  // Six entries are exactly two pages; there is no empty third one.
  assert.deepEqual(seen, ids);
  assert.equal(historyPage(db, { before: ids[2], limit: 3 }).next, null);
});

test("limits a page to 50 entries by default and 200 at most", () => {
  const { db, anna } = household();
  const { id } = addTask(db, clock);
  for (let i = 0; i < 201; i++) complete(db, id, anna);
  assert.equal(historyPage(db).entries.length, 50);
  assert.equal(historyPage(db, { limit: 1000 }).entries.length, 200);
});

test("the history of an unknown task is a 404", () => {
  assert.equal(refusal(() => taskHistory(household().db, 99)).status, 404);
});
