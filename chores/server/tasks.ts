// The tasks and everything that can happen to them (SPEC "Tasks", "Falling
// due"). When a task falls due again is decided by `shared/schedule.ts`; here
// it is written down, together with what is needed to take it back.
import type { DatabaseSync } from "node:sqlite";
import type {
  CompleteInput,
  Completion,
  CompletionKind,
  PostponeInput,
  Task,
  TaskInput,
  TaskUpdate,
} from "../shared/api.ts";
import {
  isIsoDate,
  maxDay,
  type Interval,
  type IntervalUnit,
  type IsoDate,
} from "../shared/dates.ts";
import { nextDue, SCHEDULES, type Schedule } from "../shared/schedule.ts";
import type { Clock } from "./clock.ts";
import { inTransaction } from "./db.ts";
import { getCompletion } from "./history.ts";
import { httpMessage } from "./http.ts";
import { refuseInvalid, rowExists, textProblem, trimmed, type FieldErrors } from "./validation.ts";

const MAX_TITLE = 120;
const MAX_NOTE = 2000;
const MAX_INTERVAL = 365;
const UNITS: readonly IntervalUnit[] = ["day", "week", "month", "year"];

/**
 * No task is due later than this. Days are compared as text, which only works
 * for years of four digits: searching a fixed grid for a slot past the year
 * 9999 would never end, and the server with it.
 */
const LAST_DAY: IsoDate = "2999-12-31";

/** Nothing was done earlier than this; such a day is a slip in the year. */
const FIRST_DONE_DAY: IsoDate = "2000-01-01";

const GONE = "Diese Aufgabe gibt es nicht mehr.";
const ALREADY_DONE = "Das hat gerade schon jemand erledigt.";
const ALREADY_SKIPPED = "Das wurde gerade schon übersprungen.";
const CHANGED = "Die Aufgabe wurde gerade geändert. Schau noch einmal drauf.";

interface TaskRow {
  id: number;
  title: string;
  note: string;
  room_id: number | null;
  kind: Task["kind"];
  interval_count: number | null;
  interval_unit: IntervalUnit | null;
  schedule: Schedule | null;
  anchor_on: IsoDate | null;
  due_on: IsoDate | null;
  scheduled_on: IsoDate | null;
  visibility: Task["visibility"];
  assignee_id: number | null;
  remind: number;
  created_at: string;
  done_at: string | null;
}

const byTitle = new Intl.Collator("de").compare;

/** Every open task, the most urgent first and those without a date last. */
export function listTasks(db: DatabaseSync): Task[] {
  const rows = db
    .prepare(
      `SELECT t.*, c.id AS last_id, c.done_on AS last_on, c.member_id AS last_member,
              (SELECT MAX(id) FROM completions WHERE task_id = t.id) AS last_entry
         FROM tasks t
         LEFT JOIN completions c
           ON c.id = (SELECT MAX(id) FROM completions WHERE task_id = t.id AND kind = 'done')
        WHERE t.deleted_at IS NULL AND t.done_at IS NULL
        ORDER BY t.id`,
    )
    .all() as unknown as (TaskRow & {
    last_id: number | null;
    last_on: IsoDate;
    last_member: number | null;
    last_entry: number | null;
  })[];

  // Sorted here because SQLite would put "Übertöpfe" after "Zimmer".
  rows.sort((a, b) => {
    if (a.due_on === b.due_on) return byTitle(a.title, b.title);
    if (a.due_on === null) return 1;
    if (b.due_on === null) return -1;
    return a.due_on < b.due_on ? -1 : 1;
  });

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    note: row.note,
    roomId: row.room_id,
    kind: row.kind,
    interval: intervalOf(row),
    schedule: row.schedule,
    // A one-off task has the column filled as well, but no schedule it counts for.
    anchorOn: row.kind === "recurring" ? row.anchor_on : null,
    dueOn: row.due_on,
    scheduledOn: row.scheduled_on,
    visibility: row.visibility,
    assigneeId: row.assignee_id,
    remind: row.remind === 1,
    createdAt: row.created_at,
    lastDone:
      row.last_id === null
        ? null
        : {
            completionId: row.last_id,
            kind: "done",
            doneOn: row.last_on,
            memberId: row.last_member,
          },
    lastEntryId: row.last_entry,
  }));
}

export function createTask(db: DatabaseSync, clock: Clock, input: TaskInput): void {
  const task = readInput(db, input);
  const now = clock.now().toISOString();
  db.prepare(
    `INSERT INTO tasks (title, note, room_id, kind, interval_count, interval_unit, schedule,
                        anchor_on, due_on, scheduled_on, visibility, assignee_id, remind,
                        created_at, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    task.title,
    task.note,
    task.roomId,
    task.kind,
    task.interval?.count ?? null,
    task.interval?.unit ?? null,
    task.schedule,
    task.dueOn,
    task.dueOn,
    task.dueOn,
    task.visibility,
    task.assigneeId,
    task.remind ? 1 : 0,
    now,
    now,
  );
}

/**
 * Changes the fields that were sent. The rest stays as it is now, not as the
 * editor was showing it: the other phone may have changed it meanwhile.
 */
export function updateTask(
  db: DatabaseSync,
  clock: Clock,
  id: number,
  input: TaskUpdate,
): void {
  inTransaction(db, () => {
    const old = findTask(db, id);
    if (old.done_at !== null) throw httpMessage(409, ALREADY_DONE);
    const task = readInput(db, merged(old, input));

    // Only a real change restarts the schedule. Correcting the title of a
    // postponed task must not move its grid to the postponed day.
    const restarts =
      task.kind !== old.kind ||
      task.interval?.count !== intervalOf(old)?.count ||
      task.interval?.unit !== intervalOf(old)?.unit ||
      task.schedule !== old.schedule ||
      task.dueOn !== old.due_on;

    db.prepare(
      `UPDATE tasks
          SET title = ?, note = ?, room_id = ?, kind = ?, interval_count = ?, interval_unit = ?,
              schedule = ?, anchor_on = ?, due_on = ?, scheduled_on = ?, visibility = ?,
              assignee_id = ?, remind = ?, changed_at = ?
        WHERE id = ?`,
    ).run(
      task.title,
      task.note,
      task.roomId,
      task.kind,
      task.interval?.count ?? null,
      task.interval?.unit ?? null,
      task.schedule,
      restarts ? task.dueOn : old.anchor_on,
      task.dueOn,
      restarts ? task.dueOn : old.scheduled_on,
      task.visibility,
      task.assigneeId,
      task.remind ? 1 : 0,
      clock.now().toISOString(),
      id,
    );
  });
}

/** Takes the task off every list; its history stays. */
export function deleteTask(db: DatabaseSync, clock: Clock, id: number): void {
  inTransaction(db, () => {
    if (findTask(db, id).done_at !== null) throw httpMessage(409, ALREADY_DONE);
    const now = clock.now().toISOString();
    db.prepare("UPDATE tasks SET deleted_at = ?, changed_at = ? WHERE id = ?").run(now, now, id);
  });
}

/** Brings a deleted task back. One that isn't deleted (any more) is fine as it is. */
export function restoreTask(db: DatabaseSync, clock: Clock, id: number): void {
  inTransaction(db, () => {
    const task = db.prepare("SELECT done_at FROM tasks WHERE id = ?").get(id) as
      | Pick<TaskRow, "done_at">
      | undefined;
    if (!task) throw httpMessage(404, GONE);
    if (task.done_at !== null) throw httpMessage(409, ALREADY_DONE);
    db.prepare("UPDATE tasks SET deleted_at = NULL, changed_at = ? WHERE id = ?").run(
      clock.now().toISOString(),
      id,
    );
  });
}

export function completeTask(
  db: DatabaseSync,
  clock: Clock,
  id: number,
  input: CompleteInput,
): Completion {
  return inTransaction(db, () => {
    const task = findTask(db, id);
    requireMember(db, input.memberId);
    requireSameOccurrence(db, task, input);

    const doneOn = input.doneOn ?? clock.today();
    if (!isIsoDate(doneOn)) throw httpMessage(422, "Das ist kein gültiges Datum.");
    if (doneOn > clock.today()) {
      throw httpMessage(422, "Das Datum darf nicht in der Zukunft liegen.");
    }
    if (doneOn < FIRST_DONE_DAY) {
      throw httpMessage(422, "Das Datum liegt zu weit in der Vergangenheit.");
    }
    return closeOccurrence(db, clock, task, "done", input.memberId, doneOn);
  });
}

/**
 * Moves a recurring task on without it being done, as if it had been done today
 * or, when it isn't due yet, on its due date: skipping never brings it forward.
 */
export function skipTask(
  db: DatabaseSync,
  clock: Clock,
  id: number,
  input: CompleteInput,
): Completion {
  return inTransaction(db, () => {
    const task = findTask(db, id);
    if (task.kind !== "recurring") {
      throw httpMessage(422, "Nur wiederkehrende Aufgaben lassen sich überspringen.");
    }
    requireMember(db, input.memberId);
    requireSameOccurrence(db, task, input);
    const today = clock.today();
    const from = maxDay(today, task.due_on ?? today);
    return closeOccurrence(db, clock, task, "skipped", input.memberId, today, from);
  });
}

/**
 * Moves the open occurrence only. The schedule stays, and with it the day a
 * recurring task was scheduled for; a one-off task has no other than its date.
 */
export function postponeTask(
  db: DatabaseSync,
  clock: Clock,
  id: number,
  input: PostponeInput,
): void {
  inTransaction(db, () => {
    const task = findTask(db, id);
    requireSameOccurrence(db, task, input);
    const problem =
      dayProblem(input.to) ??
      (input.to < clock.today() && input.undo !== true
        ? "Das Datum darf nicht in der Vergangenheit liegen."
        : null);
    if (problem) refuseInvalid({ to: problem });
    db.prepare("UPDATE tasks SET due_on = ?, scheduled_on = ?, changed_at = ? WHERE id = ?").run(
      input.to,
      task.kind === "one_off" ? input.to : task.scheduled_on,
      clock.now().toISOString(),
      id,
    );
  });
}

/**
 * Takes the latest entry of a task back, unless the task was changed since: the
 * occurrence is open again as it was.
 */
export function undoCompletion(db: DatabaseSync, clock: Clock, id: number): void {
  inTransaction(db, () => {
    const completion = getCompletion(db, id);
    if (!completion?.undoable) {
      throw httpMessage(409, "Das geht nicht mehr rückgängig: Die Aufgabe wurde seitdem geändert.");
    }
    // The task may have become a one-off since, whose scheduled day is its date.
    db.prepare(
      `UPDATE tasks
          SET due_on = c.prev_due_on, done_at = NULL, changed_at = ?,
              scheduled_on = CASE tasks.kind WHEN 'one_off' THEN c.prev_due_on
                                             ELSE c.prev_scheduled_on END
         FROM completions c
        WHERE c.id = ? AND tasks.id = c.task_id`,
    ).run(clock.now().toISOString(), id);
    db.prepare("DELETE FROM completions WHERE id = ?").run(id);
  });
}

/**
 * Records the open occurrence and moves the task on; a one-off task is closed.
 * The next due date counts from `from`, which only for a skip isn't `doneOn`.
 */
function closeOccurrence(
  db: DatabaseSync,
  clock: Clock,
  task: TaskRow,
  kind: CompletionKind,
  memberId: number,
  doneOn: IsoDate,
  from = doneOn,
): Completion {
  const now = clock.now().toISOString();
  const interval = intervalOf(task);
  let next: IsoDate | null = null;
  if (interval && task.schedule && task.anchor_on && task.scheduled_on) {
    // Skipping ahead over and over is the one way past the last day.
    const base = task.schedule === "fixed" ? maxDay(task.scheduled_on, from) : from;
    if (base > LAST_DAY) {
      throw httpMessage(422, "Der nächste Termin liegt zu weit in der Zukunft.");
    }
    const recurrence = { schedule: task.schedule, interval, anchorOn: task.anchor_on };
    next = nextDue(recurrence, task.scheduled_on, from);
    db.prepare("UPDATE tasks SET due_on = ?, scheduled_on = ?, changed_at = ? WHERE id = ?").run(
      next,
      next,
      now,
      task.id,
    );
  } else {
    db.prepare("UPDATE tasks SET done_at = ?, changed_at = ? WHERE id = ?").run(now, now, task.id);
  }

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO completions (task_id, kind, member_id, done_on, at, prev_due_on,
                                prev_scheduled_on, next_due_on)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(task.id, kind, memberId, doneOn, now, task.due_on, task.scheduled_on, next);
  return getCompletion(db, Number(lastInsertRowid))!;
}

/** The task, also when it is a one-off task already done; 404 when unknown or deleted. */
function findTask(db: DatabaseSync, id: number): TaskRow {
  const row = db.prepare("SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL").get(id) as
    | TaskRow
    | undefined;
  if (!row) throw httpMessage(404, GONE);
  return row;
}

function requireMember(db: DatabaseSync, id: unknown): void {
  if (!rowExists(db, "members", id)) throw httpMessage(422, "Diese Person gibt es nicht.");
}

/**
 * Refuses when the phone was showing another occurrence than the open one, so
 * that two phones never complete the same one twice. A one-off task that is
 * done has no open occurrence left, whatever its date. The due date alone
 * doesn't tell: a daily task recorded as done yesterday is due today again.
 */
function requireSameOccurrence(
  db: DatabaseSync,
  task: TaskRow,
  shown: Pick<CompleteInput, "dueOn" | "lastEntryId">,
): void {
  const latest = db
    .prepare("SELECT id, kind FROM completions WHERE task_id = ? ORDER BY id DESC LIMIT 1")
    .get(task.id) as { id: number; kind: CompletionKind } | undefined;
  const sameDate = task.done_at === null && task.due_on === shown.dueOn;
  const sameEntry = shown.lastEntryId === undefined || (latest?.id ?? null) === shown.lastEntryId;
  if (sameDate && sameEntry) return;

  // The message says what happened as far as that can be told: an entry the
  // phone hasn't seen means the other member did or skipped the task; anything
  // else was an edit, a postponement or an undo.
  const unseen = latest !== undefined && latest.id > (shown.lastEntryId ?? 0);
  if (unseen && shown.lastEntryId !== undefined) {
    throw httpMessage(409, latest.kind === "done" ? ALREADY_DONE : ALREADY_SKIPPED);
  }
  throw httpMessage(409, task.done_at !== null ? ALREADY_DONE : CHANGED);
}

function intervalOf(row: TaskRow): Interval | null {
  return row.interval_count === null || row.interval_unit === null
    ? null
    : { count: row.interval_count, unit: row.interval_unit };
}

function dayProblem(day: unknown): string | null {
  if (!isIsoDate(day)) return "Das ist kein gültiges Datum.";
  return day > LAST_DAY ? "Das Datum liegt zu weit in der Zukunft." : null;
}

function isInterval(value: unknown): value is Interval {
  if (typeof value !== "object" || value === null) return false;
  const { count, unit } = value as Partial<Interval>;
  return (
    Number.isInteger(count) && count! >= 1 && count! <= MAX_INTERVAL && UNITS.includes(unit!)
  );
}

/** The task as it is now, with the fields that were sent in place of its own. */
function merged(row: TaskRow, changes: TaskUpdate): TaskInput {
  const now: TaskInput = {
    title: row.title,
    note: row.note,
    roomId: row.room_id,
    kind: row.kind,
    interval: intervalOf(row),
    schedule: row.schedule,
    dueOn: row.due_on,
    visibility: row.visibility,
    assigneeId: row.assignee_id,
    remind: row.remind === 1,
  };
  // Whatever else is in the body is dropped later, by readInput.
  return { ...now, ...changes };
}

/** The checked input as it is stored: trimmed, and without a recurrence on a one-off task. */
function readInput(db: DatabaseSync, input: TaskInput): TaskInput {
  const errors: FieldErrors = {};
  const title = trimmed(input.title);
  const titleProblem = textProblem(title, "Titel", MAX_TITLE);
  if (titleProblem) errors.title = titleProblem;

  if (typeof input.note !== "string") errors.note = "Notiz fehlt.";
  else if (input.note.length > MAX_NOTE) {
    errors.note = `Notiz ist zu lang (höchstens ${MAX_NOTE} Zeichen).`;
  }

  if (input.roomId !== null && !rowExists(db, "rooms", input.roomId)) {
    errors.roomId = "Diesen Bereich gibt es nicht mehr.";
  }

  const recurring = input.kind === "recurring";
  if (!recurring && input.kind !== "one_off") errors.kind = "Art der Aufgabe fehlt.";
  if (recurring) {
    if (!input.interval) errors.interval = "Intervall fehlt.";
    else if (!isInterval(input.interval)) {
      errors.interval = `Intervall muss zwischen 1 und ${MAX_INTERVAL} liegen.`;
    }
    if (!SCHEDULES.includes(input.schedule!)) errors.schedule = "Terminart fehlt.";
  }

  if (input.dueOn === null || input.dueOn === undefined) {
    if (recurring) errors.dueOn = "Datum fehlt.";
  } else {
    const problem = dayProblem(input.dueOn);
    if (problem) errors.dueOn = problem;
  }

  if (input.visibility !== "shared" && input.visibility !== "personal") {
    errors.visibility = "Sichtbarkeit fehlt.";
  }
  if (input.assigneeId === null || input.assigneeId === undefined) {
    if (input.visibility === "personal") errors.assigneeId = "Zuständige Person fehlt.";
  } else if (!rowExists(db, "members", input.assigneeId)) {
    errors.assigneeId = "Diese Person gibt es nicht.";
  }

  if (typeof input.remind !== "boolean") errors.remind = "Angabe zur Erinnerung fehlt.";

  refuseInvalid(errors);
  return {
    title,
    note: input.note,
    roomId: input.roomId,
    kind: input.kind,
    interval: recurring ? input.interval : null,
    schedule: recurring ? input.schedule : null,
    dueOn: input.dueOn ?? null,
    visibility: input.visibility,
    assigneeId: input.assigneeId ?? null,
    remind: input.remind,
  };
}
