import type { IncomingMessage } from "node:http";
import type { ApiError } from "../shared/api.ts";

/**
 * An answer with a status code other than 200. The fields are spelled out
 * because Node's type stripping only erases types and can't transpile
 * parameter properties.
 */
export class HttpError extends Error {
  status: number;
  payload: ApiError;

  constructor(status: number, payload: ApiError) {
    super(`HTTP ${status}: ${payload.error}`);
    this.status = status;
    this.payload = payload;
  }
}

/** An HttpError that is just a message for the user, in German. */
export function httpMessage(status: number, message: string): HttpError {
  return new HttpError(status, { error: message });
}

/** A body that is too large is not a task list; it is refused unread. */
const MAX_BODY_BYTES = 100_000;

/** The request body, parsed as JSON. An empty body is an empty object. */
export async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw httpMessage(413, "Die Anfrage ist zu groß.");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw httpMessage(400, "Die Anfrage ist kein gültiges JSON.");
  }
}
