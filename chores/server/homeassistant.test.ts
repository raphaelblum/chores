// The client against a throwaway HTTP server standing in for Home Assistant
// and the Supervisor: what is asked, with which token, and what each kind of
// failure turns into.
import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createHomeAssistant, UnknownPhoneError, type HomeAssistant } from "./homeassistant.ts";
import { HttpError } from "./http.ts";

const TOKEN = "secret-token";

interface Asked {
  route: string;
  authorization: string | undefined;
  body: string;
}

type Answers = Record<string, { status?: number; body: unknown }>;

/** A server with fixed answers, 404 for the rest, and a client pointed at it. */
async function serve(
  t: TestContext,
  answers: Answers,
): Promise<{ ha: HomeAssistant; asked: Asked[]; url: string }> {
  const asked: Asked[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    const route = `${req.method} ${req.url}`;
    asked.push({ route, authorization: req.headers.authorization, body });
    const answer = answers[route] ?? { status: 404, body: { message: "Not found" } };
    res.writeHead(answer.status ?? 200);
    res.end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ha = createHomeAssistant({ apiUrl: `${url}/core/api`, token: TOKEN, supervisorUrl: url });
  return { ha, asked, url };
}

function httpError(status: number, message?: RegExp): (err: unknown) => boolean {
  return (err) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, status);
    assert.ok(!err.message.includes(TOKEN));
    if (message) assert.match(err.payload.error, message);
    return true;
  };
}

const PUSH = "POST /core/api/services/notify/mobile_app_pixel_8";
const NOTE = { title: "Heute fällig", message: "Müll", data: { tag: "x" } };

test("lists the phones by label and nothing else", async (t) => {
  const { ha, asked } = await serve(t, {
    "GET /core/api/services": {
      body: [
        { domain: "light", services: { mobile_app_lamp: {} } },
        {
          domain: "notify",
          services: { notify: {}, mobile_app_pixel_8: {}, all_devices: {}, mobile_app_annas_iphone: {} },
        },
      ],
    },
  });
  assert.deepEqual(await ha.phones(), [
    { service: "mobile_app_annas_iphone", label: "Annas iPhone" },
    { service: "mobile_app_pixel_8", label: "Pixel 8" },
  ]);
  assert.equal(asked[0]?.authorization, `Bearer ${TOKEN}`);
});

test("has no phones when Home Assistant has no notify actions", async (t) => {
  const { ha } = await serve(t, { "GET /core/api/services": { body: [] } });
  assert.deepEqual(await ha.phones(), []);
});

test("pushes the notification as it is, with the token as a Bearer header", async (t) => {
  const { ha, asked } = await serve(t, { [PUSH]: { body: [] } });
  await ha.notify("mobile_app_pixel_8", NOTE);
  assert.equal(asked.length, 1);
  assert.equal(asked[0]?.route, PUSH);
  assert.equal(asked[0]?.authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(JSON.parse(asked[0]!.body), NOTE);
});

test("reports a phone Home Assistant doesn't know", async (t) => {
  const { ha } = await serve(t, {
    [PUSH]: { status: 400, body: { message: "Bad Request" } },
    "GET /core/api/config": { body: { state: "RUNNING" } },
  });
  await assert.rejects(ha.notify("mobile_app_pixel_8", NOTE), UnknownPhoneError);
});

test("doesn't take a phone for gone while Home Assistant is starting or can't say", async (t) => {
  for (const config of [
    { body: { state: "STARTING" } },
    { body: {} },
    { body: "null" },
    { body: "<html>" },
    { status: 502, body: "" },
  ]) {
    const { ha } = await serve(t, {
      [PUSH]: { status: 400, body: { message: "Bad Request" } },
      "GET /core/api/config": config,
    });
    await assert.rejects(ha.notify("mobile_app_pixel_8", NOTE), httpError(503, /nicht bereit/));
  }
});

test("refuses any other action before asking Home Assistant", async (t) => {
  const { ha, asked } = await serve(t, {});
  for (const service of [
    "notify",
    "mobile_app_",
    "mobile_app_x/../notify",
    "mobile_app_Pixel",
    "mobile_app_x?y",
    "mobile_app_x\n",
    "",
  ]) {
    await assert.rejects(ha.notify(service, NOTE), UnknownPhoneError);
  }
  assert.equal(asked.length, 0);
});

test("passes on why Home Assistant refused, without the token", async (t) => {
  const { ha } = await serve(t, {
    [PUSH]: { status: 500, body: { message: `not connected (${TOKEN})` } },
    "GET /core/api/services": { status: 401, body: "" },
  });
  await assert.rejects(ha.notify("mobile_app_pixel_8", NOTE), httpError(502, /not connected/));
  await assert.rejects(ha.phones(), httpError(502, /HTTP 401/));
});

test("copes with a refusal whose message isn't text", async (t) => {
  const { ha } = await serve(t, { [PUSH]: { status: 500, body: { message: { code: 7 } } } });
  await assert.rejects(ha.notify("mobile_app_pixel_8", NOTE), httpError(502, /code/));
});

test("answers 502 when the answer can't be read", async (t) => {
  const { ha } = await serve(t, { "GET /core/api/services": { body: "<html>" } });
  await assert.rejects(ha.phones(), httpError(502));
});

test("answers 504 when nobody is there", async () => {
  // Port 1 is reserved and has no listener.
  const ha = createHomeAssistant({
    apiUrl: "http://127.0.0.1:1/api",
    token: TOKEN,
    supervisorUrl: "http://127.0.0.1:1",
  });
  await assert.rejects(ha.phones(), httpError(504));
  assert.equal(await ha.timeZone(), null);
  assert.equal(await ha.panelPath(), null);
});

test("keeps a malformed token out of the error", async (t) => {
  const { url } = await serve(t, {});
  const ha = createHomeAssistant({ apiUrl: url, token: `${TOKEN}\n${TOKEN}`, supervisorUrl: null });
  await assert.rejects(ha.phones(), httpError(504));
});

test("is unavailable without a token", async () => {
  const ha = createHomeAssistant({ apiUrl: "http://127.0.0.1:1", token: undefined, supervisorUrl: null });
  assert.equal(ha.available, false);
  await assert.rejects(ha.phones(), httpError(503));
  await assert.rejects(ha.notify("mobile_app_pixel_8", NOTE), httpError(503));
  assert.equal(await ha.timeZone(), null);
});

test("reads the time zone, and only one that exists", async (t) => {
  const answers: Answers = { "GET /core/api/config": { body: { time_zone: "Europe/Vienna" } } };
  const { ha } = await serve(t, answers);
  assert.equal(await ha.timeZone(), "Europe/Vienna");
  answers["GET /core/api/config"] = { body: { time_zone: "Mars/Olympus" } };
  assert.equal(await ha.timeZone(), null);
  answers["GET /core/api/config"] = { body: {} };
  assert.equal(await ha.timeZone(), null);
});

test("asks the Supervisor for the panel until it knows it, then never again", async (t) => {
  const answers: Answers = {};
  const { ha, asked } = await serve(t, answers);
  assert.equal(await ha.panelPath(), null);
  answers["GET /addons/self/info"] = { body: { result: "ok", data: { slug: "a1b2c3_chores" } } };
  assert.equal(await ha.panelPath(), "/a1b2c3_chores");
  assert.equal(await ha.panelPath(), "/a1b2c3_chores");
  assert.equal(asked.length, 2);
  assert.equal(asked[1]?.authorization, `Bearer ${TOKEN}`);
});

test("has no panel outside the Supervisor", async (t) => {
  const { url, asked } = await serve(t, {});
  const ha = createHomeAssistant({ apiUrl: url, token: TOKEN, supervisorUrl: null });
  assert.equal(await ha.panelPath(), null);
  assert.equal(asked.length, 0);
});
