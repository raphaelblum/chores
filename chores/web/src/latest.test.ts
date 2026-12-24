import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createGate } from "./latest.ts";

test("a read with nothing else going on is shown", () => {
  const gate = createGate();
  const accept = gate.reading();
  assert.equal(accept(), true);
});

test("a read that a write overtook is thrown away", () => {
  const gate = createGate();
  const accept = gate.reading();
  const done = gate.writing();
  done();
  assert.equal(accept(), false);
});

test("a read that returns while a write is on its way is thrown away", () => {
  const gate = createGate();
  const accept = gate.reading();
  gate.writing();
  assert.equal(accept(), false);
});

test("a read started during a write is thrown away, even when the write is back first", () => {
  const gate = createGate();
  const done = gate.writing();
  const accept = gate.reading();
  done();
  assert.equal(accept(), false);
});

test("a read started after the write is shown", () => {
  const gate = createGate();
  gate.writing()();
  assert.equal(gate.reading()(), true);
});

test("of two reads the one that started later wins", () => {
  const gate = createGate();
  const slow = gate.reading();
  const fast = gate.reading();
  assert.equal(fast(), true);
  assert.equal(slow(), false);
});

test("reads that return in order are both shown", () => {
  const gate = createGate();
  const first = gate.reading();
  const second = gate.reading();
  assert.equal(first(), true);
  assert.equal(second(), true);
});

test("ending a write twice counts once", () => {
  const gate = createGate();
  const done = gate.writing();
  done();
  const accept = gate.reading();
  done();
  assert.equal(accept(), true);
});

test("writes side by side ask for one more read, once both are back", () => {
  const gate = createGate();
  const first = gate.writing();
  const second = gate.writing();
  first();
  assert.equal(gate.overlapped(), false);
  second();
  assert.equal(gate.overlapped(), true);
  assert.equal(gate.overlapped(), false);
});

test("writes one after the other need no extra read", () => {
  const gate = createGate();
  gate.writing()();
  gate.writing()();
  assert.equal(gate.overlapped(), false);
});
