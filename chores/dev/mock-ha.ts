// A tiny stand-in for Home Assistant, for local development and end-to-end
// tests: it knows two phones, prints what is pushed to them and keeps it for
// `GET /sent`. Start it with `npm run dev:ha` and point the server at it with
// HA_API_URL=http://localhost:8123/api HA_TOKEN=dev.
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_HA_PORT ?? 8123);
const TOKEN = "dev";
const PHONES = ["mobile_app_pixel_8", "mobile_app_annas_iphone"];

/** The body as it was pushed, plus the phone it went to. */
type Sent = { service: string } & Record<string, unknown>;

let sent: Sent[] = [];

const server = createServer(async (req, res) => {
  const answer = (status: number, body: unknown): void => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const body = Buffer.concat(chunks).toString("utf8");

  if (req.headers.authorization !== `Bearer ${TOKEN}`) {
    return answer(401, { message: "Unauthorized" });
  }
  const route = `${req.method} ${req.url}`;
  if (route === "GET /api/config") {
    return answer(200, { time_zone: "Europe/Vienna", state: "RUNNING" });
  }
  if (route === "GET /api/services") {
    const notify = Object.fromEntries([...PHONES, "notify"].map((name) => [name, {}]));
    return answer(200, [
      { domain: "light", services: { turn_on: {}, turn_off: {} } },
      { domain: "notify", services: notify },
    ]);
  }
  if (route === "GET /sent") return answer(200, sent);
  if (route === "DELETE /sent") {
    sent = [];
    return answer(200, sent);
  }
  const service = /^POST \/api\/services\/notify\/([^/?]+)$/.exec(route)?.[1];
  if (service !== undefined) {
    // What Home Assistant answers for an action it doesn't have.
    if (!PHONES.includes(service)) return answer(400, { message: "Bad Request" });
    let notification: Record<string, unknown>;
    try {
      notification = JSON.parse(body) as Record<string, unknown>;
    } catch {
      return answer(400, { message: "Data should be valid JSON." });
    }
    sent.push({ ...notification, service });
    console.log(`→ ${service}`, notification);
    return answer(200, []);
  }
  answer(404, { message: "Not found" });
});

// Only this machine: the token is no secret.
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Mock Home Assistant on http://localhost:${PORT}/api (token: ${TOKEN})`);
});
