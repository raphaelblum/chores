import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { inTransaction, openDb } from "./db.ts";
import { deleteRoom, listRooms } from "./rooms.ts";

/** A path for a database that outlives being closed, until the test ends. */
function dbFile(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "chores-db-"));
  t.after(() => rmSync(dir, { recursive: true }));
  return join(dir, "chores.db");
}

test("a deleted room doesn't come back with the next start", (t) => {
  const path = dbFile(t);
  const first = openDb(path);
  deleteRoom(first, listRooms(first).at(-1)!.id);
  first.close();
  const second = openDb(path);
  assert.equal(listRooms(second).length, 5);
  second.close();
});

test("a first start that is cut off doesn't leave the rooms there twice", (t) => {
  const path = dbFile(t);
  const cut = new DatabaseSync(path);
  cut.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TRIGGER cut BEFORE INSERT ON settings WHEN NEW.key = 'rooms_seeded'
            BEGIN SELECT RAISE(ABORT, 'cut off'); END`);
  assert.throws(() => openDb(path), /cut off/);
  cut.exec("DROP TRIGGER cut");
  cut.close();
  const db = openDb(path);
  assert.equal(listRooms(db).length, 6);
  db.close();
});

test("reports why a transaction failed, also when SQLite has already rolled it back", () => {
  const db = openDb(":memory:");
  // What SQLite does by itself when the disk is full.
  db.exec("CREATE TRIGGER full BEFORE INSERT ON rooms BEGIN SELECT RAISE(ROLLBACK, 'full'); END");
  assert.throws(
    () => inTransaction(db, () => db.exec("INSERT INTO rooms (name) VALUES ('Dach')")),
    /full/,
  );
});
