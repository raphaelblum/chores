// The contract between the server and the page: what travels over `api/…`, in
// both directions. SPEC.md "API" lists the endpoints; the shapes are here so
// that both sides are checked against the same types.
import type { Interval, IsoDate } from "./dates.ts";
import type { Schedule } from "./schedule.ts";

export type { Interval, IntervalUnit, IsoDate } from "./dates.ts";
export type { Schedule } from "./schedule.ts";

/** One of the two people sharing the household. */
export interface Member {
  id: number;
  name: string;
  /** 0 for the first member, 1 for the second; decides the member's colour. */
  position: 0 | 1;
  /**
   * The phone that gets this member's reminders: a Home Assistant action name
   * such as `mobile_app_pixel_8`. Null while no phone is linked.
   */
  notifyService: string | null;
  /** Home Assistant no longer knows the linked phone; it has to be linked again. */
  notifyBroken: boolean;
}

/** Where in the household a task belongs ("Küche", "Keller"). */
export interface Room {
  id: number;
  name: string;
}

export type TaskKind = "recurring" | "one_off";
export type Visibility = "shared" | "personal";

/** What the last completion of a task was, for "Zuletzt …" on the task. */
export interface LastCompletion {
  completionId: number;
  kind: CompletionKind;
  /** The day it was done (or skipped). */
  doneOn: IsoDate;
  /** Who did it; null when that member no longer exists. */
  memberId: number | null;
}

/** An open task: a recurring task, or a one-off task that isn't done yet. */
export interface Task {
  id: number;
  title: string;
  /** How-to details ("Filter unten links aufschrauben"); empty when there are none. */
  note: string;
  roomId: number | null;
  kind: TaskKind;
  /** Set for a recurring task, null for a one-off task. */
  interval: Interval | null;
  /** Set for a recurring task, null for a one-off task. */
  schedule: Schedule | null;
  /**
   * The first due date of the schedule. A fixed schedule counts its dates from
   * here, so it says which weekday or day of the month the task keeps. Null for
   * a one-off task.
   */
  anchorOn: IsoDate | null;
  /** The day the open occurrence is due. Null only for a one-off task without a date. */
  dueOn: IsoDate | null;
  /**
   * The day the open occurrence of a recurring task was due before anyone
   * postponed it; the same as `dueOn` while it wasn't postponed. Always the
   * same as `dueOn` for a one-off task.
   */
  scheduledOn: IsoDate | null;
  visibility: Visibility;
  /** Null means either member ("Egal wer"), which only a shared task can have. */
  assigneeId: number | null;
  /** Whether the assignee's phone gets a reminder when the task falls due. */
  remind: boolean;
  /** ISO timestamp. */
  createdAt: string;
  /** The last time it was done; skips don't count. */
  lastDone: LastCompletion | null;
  /**
   * The id of the task's latest history entry, done or skipped; null while it
   * has none. The page sends it back when it completes, skips or postpones, so
   * the server can tell that the other phone was faster.
   */
  lastEntryId: number | null;
}

/** What the editor sends to create a task or to change one. */
export interface TaskInput {
  title: string;
  note: string;
  roomId: number | null;
  kind: TaskKind;
  /** Required for a recurring task, null for a one-off task. */
  interval: Interval | null;
  /** Required for a recurring task, null for a one-off task. */
  schedule: Schedule | null;
  /** Required for a recurring task; a one-off task may go without. */
  dueOn: IsoDate | null;
  visibility: Visibility;
  /** Required for a personal task. */
  assigneeId: number | null;
  remind: boolean;
}

/**
 * What the editor sends to change an existing task: only the fields the member
 * changed. The server keeps the rest as it is now, which may be newer than
 * what the editor was showing: the other phone may have completed the task or
 * changed its note meanwhile, and saving a new title must not take that back.
 * The result as a whole has to be a valid task.
 */
export type TaskUpdate = Partial<TaskInput>;

export interface Settings {
  /** The time of day the reminders go out, `HH:MM` on a 24-hour clock. */
  reminderTime: string;
}

/** Everything the page shows outside the history, in one answer. */
export interface State {
  /** Today in the household's time zone; the page judges "overdue" against it. */
  today: IsoDate;
  /** Empty until the household is set up, then exactly two. */
  members: Member[];
  rooms: Room[];
  /** Every open task, of both members. The page decides what to show. */
  tasks: Task[];
  settings: Settings;
  /** Whether the server can talk to Home Assistant, so reminders can work at all. */
  homeAssistant: boolean;
  /** The add-on version from config.yaml. */
  version: string;
}

export type CompletionKind = "done" | "skipped";

/** One line of the history: a task was done, or one occurrence was skipped. */
export interface Completion {
  id: number;
  taskId: number;
  taskTitle: string;
  taskKind: TaskKind;
  /** The task has since been deleted; its history stays. */
  taskDeleted: boolean;
  kind: CompletionKind;
  /** Who did it; null when that member no longer exists. */
  memberId: number | null;
  doneOn: IsoDate;
  /** ISO timestamp of when it was recorded. */
  at: string;
  /**
   * Whether it can still be taken back: only the latest entry of a task that
   * still exists can, and only while the task still has the due date this
   * entry gave it (not after the date was edited or postponed).
   */
  undoable: boolean;
}

/** A phone Home Assistant can push to. */
export interface Phone {
  /** The action name to store on the member: `mobile_app_pixel_8`. */
  service: string;
  /** A readable name: "Pixel 8". */
  label: string;
}

// ---- Request bodies ----

export interface SetupInput {
  /** The names of the two members. */
  names: [string, string];
}

export interface MemberInput {
  name?: string;
  /** Null unlinks the phone. */
  notifyService?: string | null;
}

/**
 * Completing or skipping the open occurrence. `dueOn` and `lastEntryId` are
 * what the page was showing: if the other phone was faster, the server's
 * values differ and it answers 409 instead of completing the next occurrence
 * as well. The due date alone doesn't tell: completing can leave it where it
 * was (a daily task recorded as done yesterday).
 */
export interface CompleteInput {
  /** The active member of the device; they are recorded as having done it. */
  memberId: number;
  dueOn: IsoDate | null;
  /** The task's `lastEntryId` as the page was showing it. */
  lastEntryId?: number | null;
  /** The day it was done, today when left out. Never in the future. */
  doneOn?: IsoDate;
}

export interface PostponeInput {
  /** The due date the page was showing (see CompleteInput). */
  dueOn: IsoDate | null;
  /** The task's `lastEntryId` as the page was showing it (see CompleteInput). */
  lastEntryId?: number | null;
  /** The new due date of this occurrence. */
  to: IsoDate;
  /** Takes a postponement back: `to` is the date from before, which may have passed. */
  undo?: boolean;
}

export interface RoomInput {
  name: string;
}

// ---- Answers ----

/** The answer to completing or skipping: the new state and the entry to take back. */
export interface CompleteResult {
  state: State;
  completion: Completion;
}

export interface HistoryPage {
  entries: Completion[];
  /** Pass as `before` to read the next, older page; null at the end. */
  next: number | null;
}

/**
 * The body of every answer that isn't 2xx. `error` is German and can be shown
 * as it is. 422 names the fields that are wrong; 409 carries the current state
 * so the page can show what the other phone did.
 */
export interface ApiError {
  error: string;
  fields?: Partial<Record<keyof TaskInput | "name" | "names" | "reminderTime" | "to", string>>;
  state?: State;
}
