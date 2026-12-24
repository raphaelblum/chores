import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Completion, HistoryPage } from "../../shared/api.ts";
import { groupByDay, readHistory, withFresh, withOlder, type ReadPage } from "./history.ts";

function entry(id: number, doneOn = "2027-05-10"): Completion {
  return {
    id,
    taskId: 1,
    taskTitle: "Bad putzen",
    taskKind: "recurring",
    taskDeleted: false,
    kind: "done",
    memberId: 1,
    doneOn,
    at: "2027-05-10T09:00:00.000Z",
    undoable: false,
  };
}

/** Entries `from` down to `to`. */
const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, from - to + 1) }, (_, index) => entry(from - index));
const ids = (page: { entries: readonly Completion[] }) => page.entries.map((e) => e.id);

/** A server that has the given entries and pages them like the real one. */
function serverWith(all: Completion[]): ReadPage {
  return async ({ before, limit = 50 }) => {
    const rest = all.filter((e) => e.id < (before ?? Infinity));
    const entries = rest.slice(0, limit);
    return { entries, next: rest.length > limit ? entries.at(-1)!.id : null };
  };
}

test("the first read is one page", async () => {
  const page = await readHistory(serverWith(range(120, 1)), null);
  assert.deepEqual([page.entries.length, page.next], [50, 71]);
});

test("reading again brings what is new and ends where the list ended", async () => {
  const loaded = await readHistory(serverWith(range(120, 1)), null);
  const again = await readHistory(serverWith(range(122, 1)), loaded);
  assert.deepEqual([ids(again)[0], again.entries.length, again.next], [122, 52, 71]);
});

test("reading again reaches past the server's largest page", async () => {
  const all = range(600, 1);
  const loaded: HistoryPage = { entries: range(600, 101), next: 101 };
  const again = await readHistory(serverWith(all), loaded);
  assert.deepEqual(again, loaded);
});

test("a list that was complete stays complete", async () => {
  const loaded: HistoryPage = { entries: range(3, 1), next: null };
  assert.deepEqual(ids(await readHistory(serverWith(range(4, 1)), loaded)), [4, 3, 2, 1]);
  assert.deepEqual(await readHistory(serverWith([]), loaded), { entries: [], next: null });
});

test("the last entry shown may be the one that was taken back", async () => {
  const loaded: HistoryPage = { entries: range(120, 71), next: 71 };
  const all = range(120, 1).filter((e) => e.id !== 71);
  const again = await readHistory(serverWith(all), loaded);
  assert.deepEqual([ids(again).at(-1), again.next], [72, 71]);
  // Nothing is left below it: that was all.
  const short = await readHistory(serverWith(range(120, 72)), loaded);
  assert.equal(short.next, null);
});

test("an older page goes underneath, without entries that are there already", () => {
  const loaded: HistoryPage = { entries: range(10, 5), next: 5 };
  const all = withOlder(loaded, { entries: range(6, 1), next: null });
  assert.deepEqual([ids(all), all.next], [[10, 9, 8, 7, 6, 5, 4, 3, 2, 1], null]);
});

test("an older page that arrived during a fresh read is kept", () => {
  const loaded: HistoryPage = { entries: range(10, 3), next: 3 };
  const fresh: HistoryPage = { entries: range(11, 7), next: 7 };
  const all = withFresh(loaded, fresh, 7);
  assert.deepEqual([ids(all), all.next], [[11, 10, 9, 8, 7, 6, 5, 4, 3], 3]);
  assert.equal(withFresh({ entries: range(10, 7), next: 7 }, fresh, 7), fresh);
  assert.equal(withFresh(loaded, fresh, null), fresh);
});

test("entries stand under the day they were done, not the day they were recorded", () => {
  const days = groupByDay([entry(4, "2027-05-08"), entry(3), entry(2, "2027-05-09"), entry(1, "2027-05-09")]);
  assert.deepEqual(
    days.map(({ day, entries }) => [day, entries.map((e) => e.id)]),
    [
      ["2027-05-10", [3]],
      ["2027-05-09", [2, 1]],
      ["2027-05-08", [4]],
    ],
  );
  assert.deepEqual(groupByDay([]), []);
});
