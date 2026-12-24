// The history: what was done or skipped, by whom, newest first. Only reading;
// the entries are written and taken back in `tasks.ts`.
import type { DatabaseSync } from "node:sqlite";
import type { Completion, HistoryPage } from "../shared/api.ts";
import { httpMessage } from "./http.ts";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

type Row = Omit<Completion, "taskDeleted" | "undoable"> & {
  taskDeleted: number;
  undoable: number;
};

// Taking back an entry restores the due date it had, which is only right
// while the task is as the entry left it: closed, or due on the day it set. A
// due date chosen since then must not be lost.
const SELECT = `
  SELECT c.id, c.task_id AS taskId, t.title AS taskTitle, t.kind AS taskKind,
         t.deleted_at IS NOT NULL AS taskDeleted,
         c.kind, c.member_id AS memberId, c.done_on AS doneOn, c.at,
         t.deleted_at IS NULL
           AND (t.done_at IS NOT NULL OR t.due_on = c.next_due_on) IS TRUE
           AND c.id = (SELECT MAX(id) FROM completions WHERE task_id = c.task_id) AS undoable
    FROM completions c
    JOIN tasks t ON t.id = c.task_id`;

function toCompletion(row: Row): Completion {
  return { ...row, taskDeleted: row.taskDeleted === 1, undoable: row.undoable === 1 };
}

export function getCompletion(db: DatabaseSync, id: number): Completion | null {
  const row = db.prepare(`${SELECT} WHERE c.id = ?`).get(id) as unknown as Row | undefined;
  return row ? toCompletion(row) : null;
}

/** Everything that happened to one task, also when it is done or deleted. */
export function taskHistory(db: DatabaseSync, taskId: number): Completion[] {
  if (!db.prepare("SELECT 1 FROM tasks WHERE id = ?").get(taskId)) {
    throw httpMessage(404, "Diese Aufgabe gibt es nicht.");
  }
  const rows = db.prepare(`${SELECT} WHERE c.task_id = ? ORDER BY c.id DESC`).all(taskId);
  return (rows as unknown as Row[]).map(toCompletion);
}

/** One page of the history; `before` is the `next` of the page before it. */
export function historyPage(
  db: DatabaseSync,
  { before, limit = DEFAULT_LIMIT }: { before?: number; limit?: number } = {},
): HistoryPage {
  const size = Math.min(Math.max(limit, 1), MAX_LIMIT);
  // One more than asked for tells whether there is another page.
  const rows = db
    .prepare(`${SELECT} WHERE c.id < ? ORDER BY c.id DESC LIMIT ?`)
    .all(before ?? Number.MAX_SAFE_INTEGER, size + 1) as unknown as Row[];
  const entries = rows.slice(0, size).map(toCompletion);
  return { entries, next: rows.length > size ? entries.at(-1)!.id : null };
}
