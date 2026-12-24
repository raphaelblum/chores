// The table is only worth it if a path lands on exactly one handler with the
// right ids, so that's what's tested — the handlers here stand in for the API.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { createRouter } from "./router.ts";

const find = createRouter({
  "GET /api/tasks": () => "list",
  "POST /api/tasks": () => "create",
  // Doubles the id, so a match proves it arrives as a number.
  "PATCH /api/tasks/:id": (_req, { id }) => id * 2,
  "POST /api/tasks/:id/restore": (_req, { id }) => `restore ${id}`,
  "GET /api/tasks/:id/completions/:completionId": (_req, { id, completionId }) =>
    `${id}-${completionId}`,
});

/** Runs the matched route, or undefined if the path leads nowhere. */
function call(method: string, pathname: string): unknown {
  return find(method, pathname)?.(null as never);
}

test("finds the handler for a method and path", () => {
  assert.equal(call("GET", "/api/tasks"), "list");
  assert.equal(call("POST", "/api/tasks"), "create");
});

test("tells routes with the same path apart by method", () => {
  assert.equal(find("DELETE", "/api/tasks"), undefined);
});

test("does not know unknown paths", () => {
  assert.equal(find("GET", "/api/nope"), undefined);
  assert.equal(find("GET", "/api/tasks/1/nope"), undefined);
});

test("passes a path parameter to the handler as a number", () => {
  assert.equal(call("PATCH", "/api/tasks/42"), 84);
});

test("reads several parameters from one path", () => {
  assert.equal(call("GET", "/api/tasks/7/completions/32"), "7-32");
});

test("accepts only digits for a parameter", () => {
  assert.equal(find("PATCH", "/api/tasks/abc"), undefined);
  assert.equal(find("PATCH", "/api/tasks/1.5"), undefined);
  assert.equal(find("PATCH", "/api/tasks/"), undefined);
});

test("refuses a table entry that is not a method and a path", () => {
  assert.throws(() => createRouter({ "/api/tasks": () => "list" }), /is not/);
  assert.throws(() => createRouter({ "GET /api/tasks now": () => "list" }), /is not/);
});

test("keeps a parameter within its path segment", () => {
  assert.equal(find("PATCH", "/api/tasks/1/2"), undefined);
  assert.equal(call("POST", "/api/tasks/7/restore"), "restore 7");
});
