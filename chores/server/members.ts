// The two members of the household: their names, and the phone each one links
// for the reminders.
import type { DatabaseSync } from "node:sqlite";
import type { Member, MemberInput, SetupInput } from "../shared/api.ts";
import { PHONE_SERVICE } from "../shared/phones.ts";
import { inTransaction } from "./db.ts";
import { httpMessage } from "./http.ts";
import { refuseInvalid, rowExists, sameName, textProblem, trimmed } from "./validation.ts";

const MAX_NAME = 30;
const SAME_NAMES = "Die beiden Namen müssen verschieden sein.";


export function listMembers(db: DatabaseSync): Member[] {
  const rows = db
    .prepare(
      `SELECT id, name, position, notify_service AS notifyService, notify_broken AS notifyBroken
         FROM members
        ORDER BY position`,
    )
    .all() as unknown as (Omit<Member, "notifyBroken"> & { notifyBroken: number })[];
  return rows.map((row) => ({ ...row, notifyBroken: row.notifyBroken === 1 }));
}

/** Creates the two members, once: a household can't be set up over an existing one. */
export function setUpMembers(db: DatabaseSync, input: SetupInput): void {
  inTransaction(db, () => {
    if (listMembers(db).length > 0) {
      throw httpMessage(409, "Der Haushalt ist schon eingerichtet.");
    }
    const names: unknown = input.names;
    if (!Array.isArray(names) || names.length !== 2) {
      return refuseInvalid({ names: "Es braucht genau zwei Namen." });
    }
    const [first, second] = names.map(trimmed) as [string, string];
    const problem =
      textProblem(first, "Name", MAX_NAME) ??
      textProblem(second, "Name", MAX_NAME) ??
      (sameName(first, second) ? SAME_NAMES : null);
    if (problem) refuseInvalid({ names: problem });

    const insert = db.prepare("INSERT INTO members (name, position) VALUES (?, ?)");
    insert.run(first, 0);
    insert.run(second, 1);
  });
}

/** Renames a member, links or unlinks the phone, or both; what is left out stays. */
export function updateMember(db: DatabaseSync, id: number, input: MemberInput): void {
  inTransaction(db, () => {
    if (!rowExists(db, "members", id)) throw httpMessage(404, "Diese Person gibt es nicht.");

    if (input.name !== undefined) {
      const name = trimmed(input.name);
      const taken = listMembers(db).some((m) => m.id !== id && sameName(m.name, name));
      const problem = textProblem(name, "Name", MAX_NAME) ?? (taken ? SAME_NAMES : null);
      if (problem) refuseInvalid({ name: problem });
      db.prepare("UPDATE members SET name = ? WHERE id = ?").run(name, id);
    }

    if (input.notifyService !== undefined) {
      const service: unknown = input.notifyService;
      if (service !== null && !(typeof service === "string" && PHONE_SERVICE.test(service))) {
        throw httpMessage(422, "Dieses Handy kann nicht verknüpft werden.");
      }
      // A fresh link hasn't failed yet, even if it is the same phone again.
      db.prepare("UPDATE members SET notify_service = ?, notify_broken = 0 WHERE id = ?").run(
        service,
        id,
      );
    }
  });
}
