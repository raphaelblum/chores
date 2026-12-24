// What the domain modules share when they check a request body. The bodies come
// from outside, so nothing about them is taken for granted: the types in
// `shared/api.ts` say what the page sends, not what arrives.
import type { DatabaseSync } from "node:sqlite";
import type { ApiError } from "../shared/api.ts";
import { HttpError } from "./http.ts";

/** What is wrong, per field, in German. */
export type FieldErrors = NonNullable<ApiError["fields"]>;

/** Answers 422 if any field is wrong; the first message doubles as the summary. */
export function refuseInvalid(fields: FieldErrors): void {
  const first = Object.values(fields)[0];
  if (first !== undefined) throw new HttpError(422, { error: first, fields });
}

/** The text without surrounding blanks; anything that isn't text counts as empty. */
export function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** What is wrong with a required text, or null. `label` is its German name. */
export function textProblem(text: string, label: string, max: number): string | null {
  if (text === "") return `${label} fehlt.`;
  if (text.length > max) return `${label} ist zu lang (höchstens ${max} Zeichen).`;
  return null;
}

/** Whether two names are the same to a reader. SQLite's lower() stops at ASCII. */
export function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Whether a value from a request body is the id of an existing row. */
export function rowExists(db: DatabaseSync, table: "members" | "rooms", id: unknown): id is number {
  // Checked first because SQLite refuses to bind anything but plain values.
  if (typeof id !== "number" || !Number.isSafeInteger(id)) return false;
  return db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id) !== undefined;
}
