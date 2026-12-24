import { strict as assert } from "node:assert";
import { test } from "node:test";
import { fixedClock } from "./clock.ts";
import { openDb } from "./db.ts";
import { addTask, refusal, taskInput } from "./fixtures.ts";
import { createRoom, deleteRoom, listRooms, renameRoom } from "./rooms.ts";
import { listTasks } from "./tasks.ts";

test("a new room goes to the end", () => {
  const db = openDb(":memory:");
  createRoom(db, { name: " Dachboden " });
  assert.equal(listRooms(db).at(-1)!.name, "Dachboden");
  assert.equal(listRooms(db)[0]!.name, "Küche");
});

test("room names are required, short and unique whatever their case", () => {
  const db = openDb(":memory:");
  createRoom(db, { name: "Öltank" });
  for (const name of ["", "x".repeat(41), "KÜCHE", "öltank", undefined]) {
    const refused = refusal(() => createRoom(db, { name } as never));
    assert.equal(refused.status, 422);
    assert.ok(refused.fields?.name);
  }
});

test("a room can be renamed, also just in its case", () => {
  const db = openDb(":memory:");
  const [kitchen] = listRooms(db);
  renameRoom(db, kitchen!.id, { name: "KÜCHE" });
  assert.equal(listRooms(db)[0]!.name, "KÜCHE");
  assert.equal(refusal(() => renameRoom(db, kitchen!.id, { name: "bad" })).status, 422);
  assert.equal(refusal(() => renameRoom(db, 99, { name: "Neu" })).status, 404);
});

test("deleting a room leaves its tasks without a room", () => {
  const db = openDb(":memory:");
  const [kitchen] = listRooms(db);
  addTask(db, fixedClock("2027-05-10T08:00:00Z"), taskInput({ roomId: kitchen!.id }));
  deleteRoom(db, kitchen!.id);
  assert.equal(listTasks(db)[0]!.roomId, null);
  assert.equal(refusal(() => deleteRoom(db, kitchen!.id)).status, 404);
});
