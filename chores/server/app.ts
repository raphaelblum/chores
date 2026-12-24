// The HTTP side of Chores: the API under `/api/`, the built page for the rest.
// It doesn't listen by itself, so the tests can start it on a port of their own.
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import type { Clock } from "./clock.ts";
import type { HomeAssistant } from "./homeassistant.ts";
import { HttpError } from "./http.ts";
import type { Router } from "./router.ts";
import { apiRouter } from "./routes.ts";

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "dist");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/** `webRoot` is where the built page lies; tests bring their own. */
export function createApp(
  db: DatabaseSync,
  ha: HomeAssistant,
  clock: Clock,
  webRoot = WEB_ROOT,
): Server {
  const route = apiRouter(db, ha, clock);
  const trustedProxy = process.env.CHORES_TRUSTED_PROXY;

  return createServer(async (req, res) => {
    // Not `new URL()`: it throws on paths like `//`, and reads `//api/state`
    // as a host name.
    const pathname = (req.url ?? "/").split("?")[0]!;
    try {
      if (trustedProxy && remoteAddress(req) !== trustedProxy) {
        return send(res, 403, { error: "Chores ist nur über Home Assistant erreichbar." });
      }
      if (pathname.startsWith("/api/")) await answerApi(route, req, res, pathname);
      else await servePage(webRoot, req, res, pathname);
    } catch (err) {
      if (err instanceof HttpError) return send(res, err.status, err.payload);
      console.error(err);
      // The details are for the log; the page can only say that it went wrong.
      send(res, 500, { error: "Am Server ist etwas schiefgegangen." });
    }
  });
}

/** An IPv4 client of a socket that also listens on IPv6 shows up as `::ffff:172.30.32.2`. */
function remoteAddress(req: IncomingMessage): string | undefined {
  return req.socket.remoteAddress?.replace(/^::ffff:/i, "");
}

async function answerApi(
  route: Router,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<void> {
  const handle = route(req.method ?? "GET", pathname);
  if (!handle) return send(res, 404, { error: "Diese Adresse gibt es nicht." });
  send(res, 200, await handle(req));
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": MIME[".json"]!, "cache-control": "no-store" });
  res.end(text);
}

async function servePage(
  webRoot: string,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 404, { error: "Diese Adresse gibt es nicht." });
  }

  const file = fileFor(webRoot, pathname);
  const data = file && (await readIfThere(file));
  if (file && data) {
    // Vite puts a hash into every name under assets/, so those never change.
    // The page that names them has to be asked for each time.
    const hashed = relative(webRoot, file).startsWith(`assets${sep}`);
    res.writeHead(200, {
      "content-type": MIME[extname(file)] ?? "application/octet-stream",
      "cache-control": hashed ? "max-age=31536000, immutable" : "no-cache",
    });
    res.end(data);
    return;
  }

  // Unknown paths get the page, so that client-side routing works.
  const html = await readIfThere(join(webRoot, "index.html"));
  if (!html) return send(res, 404, { error: "Die Oberfläche fehlt (npm run build)." });
  res.writeHead(200, { "content-type": MIME[".html"]!, "cache-control": "no-cache" });
  res.end(html);
}

/** The file behind a path, or null when the path is malformed or leaves `webRoot`. */
function fileFor(webRoot: string, pathname: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // Checked after decoding and resolving: `%2e%2e%2f` is a way out as well.
  const file = resolve(webRoot, `.${path}`);
  return file.startsWith(resolve(webRoot) + sep) && !file.includes("\0") ? file : null;
}

/** What reading a path answers when there is no file behind it, however odd the path. */
const NO_FILE = new Set(["ENOENT", "EISDIR", "ENOTDIR", "ENAMETOOLONG"]);

/** The content, or null when there is no such file (a directory isn't one). */
async function readIfThere(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    if (NO_FILE.has(code ?? "")) return null;
    throw err;
  }
}
