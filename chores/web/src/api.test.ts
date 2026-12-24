// The client is the one place that knows the paths, so that is what is
// checked: every request stays relative (the ingress prefix is unknown), and
// a failure arrives as something a page can show.
import { strict as assert } from "node:assert";
import { afterEach, test } from "node:test";
import type { State, TaskInput } from "../../shared/api.ts";
import { api, ApiFailure, NO_CONNECTION } from "./api.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

interface Call {
  path: string;
  method: string;
  body: unknown;
}

/** Answers every request with the same thing and notes what was asked. */
function answerWith(status: number, body: unknown): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      path: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status });
  }) as typeof fetch;
  return calls;
}

const STATE: State = {
  today: "2027-05-10",
  members: [],
  rooms: [],
  tasks: [],
  settings: { reminderTime: "08:00" },
  homeAssistant: false,
  version: "0.1.0",
};

const TASK: TaskInput = {
  title: "Hebeanlage putzen",
  note: "",
  roomId: null,
  kind: "recurring",
  interval: { count: 1, unit: "year" },
  schedule: "after_completion",
  dueOn: "2027-05-10",
  visibility: "shared",
  assigneeId: null,
  remind: true,
};

test("every endpoint of the SPEC table is asked with a relative path", async () => {
  const calls = answerWith(200, STATE);
  await api.health();
  await api.state();
  await api.setup({ names: ["Anna", "Ben"] });
  await api.updateMember(1, { name: "Anna" });
  await api.phones();
  await api.testNotification(1);
  await api.saveSettings({ reminderTime: "08:00" });
  await api.createRoom({ name: "Garage" });
  await api.renameRoom(3, { name: "Werkstatt" });
  await api.deleteRoom(3);
  await api.createTask(TASK);
  await api.updateTask(7, TASK);
  await api.deleteTask(7);
  await api.restoreTask(7);
  await api.completeTask(7, { memberId: 1, dueOn: "2027-05-10" });
  await api.skipTask(7, { memberId: 1, dueOn: "2027-05-10" });
  await api.postponeTask(7, { dueOn: "2027-05-10", to: "2027-05-11" });
  await api.taskHistory(7);
  await api.history();
  await api.undoCompletion(9);

  assert.deepEqual(
    calls.map((call) => `${call.method} ${call.path}`),
    [
      "GET api/health",
      "GET api/state",
      "POST api/setup",
      "PATCH api/members/1",
      "GET api/phones",
      "POST api/members/1/test-notification",
      "PUT api/settings",
      "POST api/rooms",
      "PATCH api/rooms/3",
      "DELETE api/rooms/3",
      "POST api/tasks",
      "PATCH api/tasks/7",
      "DELETE api/tasks/7",
      "POST api/tasks/7/restore",
      "POST api/tasks/7/complete",
      "POST api/tasks/7/skip",
      "POST api/tasks/7/postpone",
      "GET api/tasks/7/history",
      "GET api/history",
      "DELETE api/completions/9",
    ],
  );
  for (const call of calls) {
    assert.ok(!call.path.startsWith("/") && !call.path.includes("://"), call.path);
  }
});

test("a body travels as JSON, a request without one has none", async () => {
  const calls = answerWith(200, STATE);
  await api.completeTask(7, { memberId: 2, dueOn: null, doneOn: "2027-05-09" });
  await api.deleteTask(7);
  assert.deepEqual(calls[0]?.body, { memberId: 2, dueOn: null, doneOn: "2027-05-09" });
  assert.equal(calls[1]?.body, undefined);
});

test("the history is paged with before and limit", async () => {
  const calls = answerWith(200, { entries: [], next: null });
  await api.history({ before: 40, limit: 20 });
  await api.history({ before: null });
  assert.equal(calls[0]?.path, "api/history?before=40&limit=20");
  assert.equal(calls[1]?.path, "api/history");
});

test("a 409 carries the server's words and the state to adopt", async () => {
  answerWith(409, { error: "Das hat gerade schon jemand erledigt.", state: STATE });
  await assert.rejects(api.completeTask(7, { memberId: 1, dueOn: "2027-05-10" }), (err) => {
    assert.ok(err instanceof ApiFailure);
    assert.equal(err.status, 409);
    assert.equal(err.message, "Das hat gerade schon jemand erledigt.");
    assert.deepEqual(err.state, STATE);
    assert.deepEqual(err.fields, {});
    return true;
  });
});

test("a 422 names the fields", async () => {
  answerWith(422, { error: "Titel fehlt.", fields: { title: "Titel fehlt." } });
  await assert.rejects(api.createTask(TASK), (err) => {
    assert.ok(err instanceof ApiFailure);
    assert.equal(err.status, 422);
    assert.deepEqual(err.fields, { title: "Titel fehlt." });
    assert.equal(err.state, null);
    return true;
  });
});

test("a request that doesn't arrive says so in German", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  await assert.rejects(api.state(), (err) => {
    assert.ok(err instanceof ApiFailure);
    assert.equal(err.status, 0);
    assert.equal(err.message, NO_CONNECTION);
    return true;
  });
});

test("a proxy's answer without the server's words counts as no connection", async () => {
  for (const status of [500, 502, 503, 504]) {
    answerWith(status, "<html>Bad Gateway</html>");
    await assert.rejects(api.state(), (err) => {
      assert.ok(err instanceof ApiFailure);
      assert.equal(err.status, status);
      assert.equal(err.message, NO_CONNECTION);
      return true;
    });
  }
});

test("the server's own failure is said in its words", async () => {
  answerWith(500, { error: "Am Server ist etwas schiefgegangen." });
  await assert.rejects(api.state(), { message: "Am Server ist etwas schiefgegangen." });
});

test("any other answer without words names its status", async () => {
  answerWith(404, "not found");
  await assert.rejects(api.state(), { message: "Der Server meldet einen Fehler (404)." });
});
