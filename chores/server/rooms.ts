// The rooms a task can belong to. The list is seeded in `db.ts` and then
// belongs to the household.
import type { DatabaseSync } from "node:sqlite";
import type { Room, RoomInput } from "../shared/api.ts";
import { httpMessage } from "./http.ts";
import { refuseInvalid, sameName, textProblem, trimmed } from "./validation.ts";

const MAX_NAME = 40;
const GONE = "Diesen Bereich gibt es nicht mehr.";

export function listRooms(db: DatabaseSync): Room[] {
  return db
    .prepare("SELECT id, name FROM rooms ORDER BY position, id")
    .all() as unknown as Room[];
}

/** Adds a room at the end of the list. */
export function createRoom(db: DatabaseSync, input: RoomInput): void {
  const name = readName(db, input);
  db.prepare(
    "INSERT INTO rooms (name, position) SELECT ?, COALESCE(MAX(position), -1) + 1 FROM rooms",
  ).run(name);
}

export function renameRoom(db: DatabaseSync, id: number, input: RoomInput): void {
  if (!listRooms(db).some((room) => room.id === id)) throw httpMessage(404, GONE);
  db.prepare("UPDATE rooms SET name = ? WHERE id = ?").run(readName(db, input, id), id);
}

/** Its tasks stay, without a room: the foreign key sets them to NULL. */
export function deleteRoom(db: DatabaseSync, id: number): void {
  const { changes } = db.prepare("DELETE FROM rooms WHERE id = ?").run(id);
  if (changes === 0) throw httpMessage(404, GONE);
}

/** The checked name; `ownId` is the room being renamed, which may keep its name. */
function readName(db: DatabaseSync, input: RoomInput, ownId?: number): string {
  const name = trimmed(input.name);
  const taken = listRooms(db).some((room) => room.id !== ownId && sameName(room.name, name));
  const problem =
    textProblem(name, "Name", MAX_NAME) ?? (taken ? "Diesen Bereich gibt es schon." : null);
  if (problem) refuseInvalid({ name: problem });
  return name;
}
