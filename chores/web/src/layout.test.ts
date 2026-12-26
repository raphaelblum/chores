import assert from "node:assert/strict";
import { test } from "node:test";
import { settleColumns, splitIntoColumns, type Placed } from "./layout.ts";

const items = (heights: Record<string, number>): Placed<string>[] =>
  Object.entries(heights).map(([key, height]) => ({ key, height }));
const split = (heights: Record<string, number>, columns = 2) =>
  Object.fromEntries(splitIntoColumns(items(heights), columns));

test("the first items go left, the rest right, split where the columns are most alike", () => {
  assert.deepEqual(split({ kitchen: 7, bath: 4, living: 4, bedroom: 3, cellar: 4, none: 7 }), {
    kitchen: 0,
    bath: 0,
    living: 0,
    bedroom: 1,
    cellar: 1,
    none: 1,
  });
});

test("one tall item gets a column to itself", () => {
  assert.deepEqual(split({ a: 10, b: 2, c: 3, d: 2 }), { a: 0, b: 1, c: 1, d: 1 });
});

test("of two splits that are alike, the one with more on the left", () => {
  assert.deepEqual(split({ a: 2, b: 2, c: 2 }), { a: 0, b: 0, c: 1 });
});

test("a single item stands on the left", () => {
  assert.deepEqual(split({ a: 5 }), { a: 0 });
});

test("one column takes everything", () => {
  assert.deepEqual(split({ a: 3, b: 2, c: 1 }, 1), { a: 0, b: 0, c: 0 });
});

test("nothing to split", () => {
  assert.deepEqual(split({}), {});
});

test("items that stay keep their column when others leave or change height", () => {
  const first = settleColumns(null, items({ a: 4, b: 4, c: 4, d: 4 }), 2, "");
  assert.deepEqual(Object.fromEntries(first.columnOf), { a: 0, b: 0, c: 1, d: 1 });
  // "a" is gone and "d" grew: a new split would move "c" to the left.
  const later = settleColumns(first, items({ b: 4, c: 4, d: 9 }), 2, "");
  assert.equal(later, first);
});

test("an item without a place yet asks for a new split", () => {
  const first = settleColumns(null, items({ a: 4, b: 4 }), 2, "");
  const later = settleColumns(first, items({ a: 4, b: 4, c: 8 }), 2, "");
  assert.deepEqual(Object.fromEntries(later.columnOf), { a: 0, b: 0, c: 1 });
});

test("a new basis asks for a new split", () => {
  const first = settleColumns(null, items({ a: 4, b: 4, c: 4, d: 4 }), 2, "");
  // Only "c" and "d" are found: kept, they would stand on the right with nothing on the left.
  const found = settleColumns(first, items({ c: 4, d: 4 }), 2, "search");
  assert.deepEqual(Object.fromEntries(found.columnOf), { c: 0, d: 1 });
});
