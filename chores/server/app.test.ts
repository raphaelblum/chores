// The app over real HTTP: that a request finds its way and that every way it
// can fail ends in the right answer. The rules themselves are tested next to
// their modules.
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { State } from "../shared/api.ts";
import { createApp } from "./app.ts";
import { fixedClock } from "./clock.ts";
import { openDb } from "./db.ts";
import { oneOff, taskInput } from "./fixtures.ts";
import { UnknownPhoneError, type HomeAssistant } from "./homeassistant.ts";
import { httpMessage } from "./http.ts";

const PHONES = [{ service: "mobile_app_pixel_8", label: "Pixel 8" }];

function fakeHomeAssistant(changes: Partial<HomeAssistant> = {}): HomeAssistant {
  return {
    available: true,
    phones: async () => PHONES,
    notify: async () => {},
    timeZone: async () => null,
    panelPath: async () => null,
    ...changes,
  };
}

interface Answer {
  status: number;
  headers: Record<string, unknown>;
  text: string;
  /** Parsed, of whatever shape; undefined for the page. */
  json: any;
}

/** Starts the app on a free port, with a small built page, until the test ends. */
async function start(t: TestContext, ha = fakeHomeAssistant()) {
  const dir = mkdtempSync(join(tmpdir(), "chores-app-"));
  const webRoot = join(dir, "dist");
  mkdirSync(join(webRoot, "assets"), { recursive: true });
  writeFileSync(join(webRoot, "index.html"), "<title>Chores</title>");
  writeFileSync(join(webRoot, "assets", "index-abc123.js"), "run()");
  writeFileSync(join(dir, "secret.txt"), "secret");

  const db = openDb(":memory:");
  const server = createApp(db, ha, fixedClock("2027-05-10T08:00:00Z"), webRoot);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true });
  });
  const { port } = server.address() as AddressInfo;

  // Not fetch(): that tidies up a path like `/../x` before sending it.
  const call = (method: string, path: string, body?: unknown) =>
    new Promise<Answer>((resolve, reject) => {
      const req = request({ port, host: "127.0.0.1", method, path, agent: false }, (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => {
          const isJson = res.headers["content-type"]?.startsWith("application/json");
          const json = isJson && text ? JSON.parse(text) : undefined;
          resolve({ status: res.statusCode!, headers: res.headers, text, json });
        });
      });
      req.on("error", reject);
      req.end(typeof body === "string" ? body : body && JSON.stringify(body));
    });
  return { call, db };
}

test("every endpoint works through a household's first day", async (t) => {
  const { call } = await start(t);
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await call(method, path, body);
    assert.equal(answer.status, 200, `${method} ${path}: ${answer.text}`);
    assert.equal(answer.headers["cache-control"], "no-store");
    return answer.json;
  };

  assert.deepEqual(await ok("GET", "/api/health"), { ok: true });
  let state: State = await ok("POST", "/api/setup", { names: ["Anna", "Ben"] });
  const [anna] = state.members;
  assert.deepEqual(await ok("GET", "/api/phones"), PHONES);
  state = await ok("PATCH", `/api/members/${anna!.id}`, { notifyService: PHONES[0]!.service });
  assert.equal(state.members[0]!.notifyService, PHONES[0]!.service);
  assert.deepEqual(await ok("POST", `/api/members/${anna!.id}/test-notification`), { ok: true });
  state = await ok("PUT", "/api/settings", { reminderTime: "07:30" });
  assert.equal(state.settings.reminderTime, "07:30");

  state = await ok("POST", "/api/rooms", { name: "Dach" });
  const room = state.rooms.at(-1)!;
  state = await ok("PATCH", `/api/rooms/${room.id}`, { name: "Dachboden" });
  assert.equal(state.rooms.at(-1)!.name, "Dachboden");
  state = await ok("DELETE", `/api/rooms/${room.id}`);
  assert.equal(state.rooms.length, 6);

  state = await ok("POST", "/api/tasks", taskInput());
  const { id } = state.tasks[0]!;
  state = await ok("PATCH", `/api/tasks/${id}`, taskInput({ title: "Bad" }));
  assert.equal(state.tasks[0]!.title, "Bad");
  state = await ok("POST", `/api/tasks/${id}/postpone`, { dueOn: "2027-05-10", to: "2027-05-11" });
  assert.equal(state.tasks[0]!.dueOn, "2027-05-11");

  const done = await ok("POST", `/api/tasks/${id}/complete`, { memberId: anna!.id, dueOn: "2027-05-11" });
  assert.equal(done.state.tasks[0].dueOn, "2027-05-17");
  await ok("POST", `/api/tasks/${id}/skip`, { memberId: anna!.id, dueOn: "2027-05-17" });
  assert.equal((await ok("GET", `/api/tasks/${id}/history`)).length, 2);
  const page = await ok("GET", "/api/history?limit=1");
  assert.equal(page.entries[0].kind, "skipped");
  const older = await ok("GET", `/api/history?before=${page.next}&limit=1`);
  assert.equal(older.entries[0].id, done.completion.id);
  state = await ok("DELETE", `/api/completions/${page.entries[0].id}`);
  assert.equal(state.tasks[0]!.dueOn, "2027-05-17");

  state = await ok("DELETE", `/api/tasks/${id}`);
  assert.deepEqual(state.tasks, []);
  state = await ok("POST", `/api/tasks/${id}/restore`);
  assert.equal(state.tasks.length, 1);
  assert.deepEqual(await ok("GET", "/api/state"), state);
});

test("an unknown API path or method is a 404 in JSON, not the page", async (t) => {
  const { call } = await start(t);
  for (const [method, path] of [["GET", "/api/nope"], ["PUT", "/api/state"], ["POST", "/"]] as const) {
    const { status, json } = await call(method, path);
    assert.equal(status, 404);
    assert.ok(json.error);
  }
});

test("a conflict carries the current state", async (t) => {
  const { call } = await start(t);
  const setup = await call("POST", "/api/setup", { names: ["Anna", "Ben"] });
  const created = await call("POST", "/api/tasks", oneOff());
  const path = `/api/tasks/${created.json.tasks[0].id}/complete`;
  const body = { memberId: setup.json.members[0].id, dueOn: null };
  assert.equal((await call("POST", path, body)).status, 200);
  const second = await call("POST", path, body);
  assert.equal(second.status, 409);
  assert.deepEqual(second.json.state.tasks, []);
  const edit = await call("PATCH", path.replace("/complete", ""), { title: "Regal" });
  assert.deepEqual([edit.status, edit.json.state.tasks], [409, []]);
  assert.equal((await call("POST", "/api/setup", {})).json.state.members.length, 2);
});

test("what the page was showing arrives with the request", async (t) => {
  const { call } = await start(t);
  const { json: setup } = await call("POST", "/api/setup", { names: ["Anna", "Ben"] });
  const daily = taskInput({ interval: { count: 1, unit: "day" } });
  const { json: created } = await call("POST", "/api/tasks", daily);
  const path = `/api/tasks/${created.tasks[0].id}`;
  const shown = { memberId: setup.members[0].id, dueOn: daily.dueOn, lastEntryId: null };
  const yesterday = { ...shown, doneOn: "2027-05-09" };
  assert.equal((await call("POST", `${path}/complete`, yesterday)).status, 200);
  const second = await call("POST", `${path}/complete`, yesterday);
  assert.equal(second.status, 409);
  assert.equal((await call("GET", "/api/history")).json.entries.length, 1);

  const { lastEntryId } = second.json.state.tasks[0];
  await call("POST", `${path}/complete`, { ...shown, lastEntryId });
  const saved = await call("PATCH", path, { title: "Bad" });
  assert.deepEqual([saved.json.tasks[0].title, saved.json.tasks[0].dueOn], ["Bad", "2027-05-11"]);
  assert.deepEqual((await call("PATCH", path, {})).json, saved.json);
});

test("a body that isn't a JSON object is a 400, a wrong field a 422", async (t) => {
  const { call } = await start(t);
  for (const body of ["{", "null", "[]", "5"]) {
    assert.equal((await call("POST", "/api/tasks", body)).status, 400);
  }
  const { status, json } = await call("POST", "/api/rooms", { name: "" });
  assert.equal(status, 422);
  assert.deepEqual(json, { error: "Name fehlt.", fields: { name: "Name fehlt." } });
  assert.equal((await call("GET", "/api/history?before=abc")).status, 400);
});

test("a body that is too large is a 413", async (t) => {
  const { call } = await start(t);
  const { status, json } = await call("POST", "/api/rooms", { name: "x".repeat(100_000) });
  assert.equal(status, 413);
  assert.ok(json.error);
});

test("passes on what Home Assistant answered", async (t) => {
  const { call } = await start(
    t,
    fakeHomeAssistant({
      phones: async () => {
        throw httpMessage(503, "Home Assistant ist nicht erreichbar.");
      },
      notify: async () => {
        throw new UnknownPhoneError();
      },
    }),
  );
  assert.equal((await call("GET", "/api/phones")).status, 503);

  const { json } = await call("POST", "/api/setup", { names: ["Anna", "Ben"] });
  const member = `/api/members/${json.members[0].id}`;
  assert.equal((await call("POST", `${member}/test-notification`)).status, 422);
  await call("PATCH", member, { notifyService: "mobile_app_pixel_8" });
  const broken = await call("POST", `${member}/test-notification`);
  assert.equal(broken.status, 409);
  assert.equal(broken.json.state.members[0].notifyBroken, true);
});

test("an unexpected failure is logged and answered without its details", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const { call } = await start(
    t,
    fakeHomeAssistant({
      phones: async () => {
        throw new Error("token abc");
      },
    }),
  );
  const { status, json } = await call("GET", "/api/phones");
  assert.equal(status, 500);
  assert.deepEqual(json, { error: "Am Server ist etwas schiefgegangen." });
  assert.equal(logged.mock.callCount(), 1);
});

test("answers only the trusted proxy when one is set", async (t) => {
  t.after(() => delete process.env.CHORES_TRUSTED_PROXY);
  process.env.CHORES_TRUSTED_PROXY = "172.30.32.2";
  const stranger = await start(t);
  assert.equal((await stranger.call("GET", "/api/state")).status, 403);
  assert.equal((await stranger.call("GET", "/")).status, 403);
  process.env.CHORES_TRUSTED_PROXY = "127.0.0.1";
  const proxy = await start(t);
  assert.equal((await proxy.call("GET", "/api/state")).status, 200);
});

test("serves the page, its assets for good and the page for unknown paths", async (t) => {
  const { call } = await start(t);
  for (const path of ["/", "/index.html", "/verlauf?x=1", "/assets", "//", "/%E0%A4%A"]) {
    const page = await call("GET", path);
    assert.deepEqual([page.status, page.text], [200, "<title>Chores</title>"], path);
    assert.equal(page.headers["cache-control"], "no-cache");
  }
  const script = await call("GET", "/assets/index-abc123.js");
  assert.equal(script.text, "run()");
  assert.equal(script.headers["content-type"], "text/javascript; charset=utf-8");
  assert.match(String(script.headers["cache-control"]), /immutable/);
});

test("never serves a file outside the built page", async (t) => {
  const { call } = await start(t);
  const ways = ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/../../secret.txt"];
  for (const path of ways) {
    assert.doesNotMatch((await call("GET", path)).text, /secret/, path);
  }
});
