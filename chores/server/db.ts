import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// As a Home Assistant add-on the database lives in /data: only that path
// survives updates and ends up in Home Assistant's backups.
export const dbPath =
  process.env.CHORES_DB ??
  (process.env.NODE_ENV === "production"
    ? "/data/chores.db"
    : join(here, "..", "data", "dev.db"));

/** The rooms a new household starts with; content, so it is German. */
const ROOMS = ["Küche", "Bad", "Wohnzimmer", "Schlafzimmer", "Keller", "Garten"];

/** Starting values of the settings table. */
const SETTINGS: Record<string, string> = {
  reminder_time: "08:00",
};

/** The database, schema applied and seeded. Tests pass `":memory:"`. */
export function openDb(path = dbPath): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  // Two phones write through one process, but a backup tool or a second
  // process may hold the file for a moment; wait instead of failing.
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(readFileSync(join(here, "schema.sql"), "utf8"));
  // Together, so that a first start that is cut off seeds the rooms anew
  // instead of a second time.
  inTransaction(db, () => seed(db));
  return db;
}

/** Creates what is missing and leaves existing rows alone; runs on every start. */
function seed(db: DatabaseSync): void {
  const setting = db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING",
  );
  for (const [key, value] of Object.entries(SETTINGS)) setting.run(key, value);

  // The rooms are seeded once only: a household that deleted "Garten" must
  // not find it back after the next start.
  const seeded = db.prepare("SELECT 1 FROM settings WHERE key = 'rooms_seeded'").get();
  if (!seeded) {
    const room = db.prepare("INSERT INTO rooms (name, position) VALUES (?, ?)");
    ROOMS.forEach((name, position) => room.run(name, position));
    setting.run("rooms_seeded", "1");
  }
}

/** All or nothing: a write that spans several rows leaves none half-written. */
export function inTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    // On some errors (disk full) SQLite has rolled back by itself. Doing it
    // again would throw, and hide the error that matters.
    if (db.isTransaction) db.exec("ROLLBACK");
    throw err;
  }
}

/** One value of the settings table, or null when it was never written. */
export function readSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function writeSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}
