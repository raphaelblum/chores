// The task editor's form as data: what the fields hold while they are being
// typed in, how that becomes the `TaskInput` the server takes, and what is
// wrong with it, in German. The limits are the server's (server/tasks.ts); it
// checks again, this only answers sooner.
import type {
  Interval,
  IntervalUnit,
  IsoDate,
  Schedule,
  Task,
  TaskInput,
  TaskKind,
  TaskUpdate,
  Visibility,
} from "../../shared/api.ts";
import { isIsoDate } from "../../shared/dates.ts";
import type { Grid } from "./format.ts";

export const MAX_TITLE = 120;
export const MAX_NOTE = 2000;
export const MAX_INTERVAL = 365;
/** For a room's name (server/rooms.ts). */
export const MAX_ROOM = 40;
/** For a member's name (server/members.ts). */
export const MAX_NAME = 30;
/** No task is due later than this (the server's limit). */
export const LAST_DAY: IsoDate = "2999-12-31";
/** Nothing was done before this (the server's limit); an earlier year is a slip while typing. */
export const FIRST_DAY: IsoDate = "2000-01-01";

/** The intervals the editor offers with one tap. */
export const INTERVAL_PRESETS: readonly Interval[] = [
  { count: 1, unit: "week" },
  { count: 2, unit: "week" },
  { count: 1, unit: "month" },
  { count: 3, unit: "month" },
  { count: 6, unit: "month" },
  { count: 1, unit: "year" },
];

export const INTERVAL_UNITS: readonly IntervalUnit[] = ["day", "week", "month", "year"];

export interface TaskDraft {
  title: string;
  note: string;
  roomId: number | null;
  kind: TaskKind;
  /** The count and unit fields are open, instead of one of the presets. */
  customInterval: boolean;
  /** As typed: it may be empty or no number while the field is being edited. */
  intervalCount: string;
  intervalUnit: IntervalUnit;
  schedule: Schedule;
  /** `YYYY-MM-DD`, or empty for a one-off task without a date. */
  dueOn: string;
  visibility: Visibility;
  assigneeId: number | null;
  remind: boolean;
}

/** What is wrong with the draft, by the field of `TaskInput` it belongs to. */
export type DraftProblems = Partial<Record<keyof TaskInput, string>>;

const isPreset = (interval: Interval) =>
  INTERVAL_PRESETS.some((p) => p.count === interval.count && p.unit === interval.unit);

/**
 * A new task as the editor opens it: weekly, counted from when it was done,
 * due today, shared and open to either member. `start` overrides that, for a
 * suggestion.
 */
export function newDraft(today: IsoDate, start: Partial<TaskInput> = {}): TaskDraft {
  const kind = start.kind ?? "recurring";
  const interval = start.interval ?? { count: 1, unit: "week" };
  return {
    title: start.title ?? "",
    note: start.note ?? "",
    roomId: start.roomId ?? null,
    kind,
    customInterval: !isPreset(interval),
    intervalCount: String(interval.count),
    intervalUnit: interval.unit,
    schedule: start.schedule ?? "after_completion",
    dueOn: start.dueOn !== undefined ? (start.dueOn ?? "") : kind === "recurring" ? today : "",
    visibility: start.visibility ?? "shared",
    assigneeId: start.assigneeId ?? null,
    remind: start.remind ?? true,
  };
}

/** An existing task as the editor opens it. */
export function draftOf(task: Task): TaskDraft {
  // A one-off task has no recurrence; should it be made recurring, it starts
  // from the same defaults as a new one.
  const interval = task.interval ?? { count: 1, unit: "week" };
  return {
    title: task.title,
    note: task.note,
    roomId: task.roomId,
    kind: task.kind,
    customInterval: !isPreset(interval),
    intervalCount: String(interval.count),
    intervalUnit: interval.unit,
    schedule: task.schedule ?? "after_completion",
    dueOn: task.dueOn ?? "",
    visibility: task.visibility,
    assigneeId: task.assigneeId,
    remind: task.remind,
  };
}

/** The interval the fields describe, or null while the count is no usable number. */
export function intervalOf(draft: TaskDraft): Interval | null {
  const text = draft.intervalCount.trim();
  if (!/^\d{1,4}$/.test(text)) return null;
  const count = Number(text);
  if (count < 1 || count > MAX_INTERVAL) return null;
  return { count, unit: draft.intervalUnit };
}

/**
 * The grid a fixed schedule will follow once the draft is saved. A new due
 * date, interval or schedule starts it over from the due date; while all of
 * them are as they were, the task keeps its grid, and an occurrence that was
 * postponed still counts for the day it was scheduled for. Null while the
 * draft has no date.
 */
export function gridOf(draft: TaskDraft, task: Task | null): Grid | null {
  if (task && task.anchorOn !== null && task.scheduledOn !== null) {
    const changes = changesOf(draft, draftOf(task));
    const restarts = (["kind", "interval", "schedule", "dueOn"] as const).some((field) => field in changes);
    if (!restarts) return { anchorOn: task.anchorOn, scheduledOn: task.scheduledOn };
  }
  return draft.dueOn === "" ? null : { anchorOn: draft.dueOn, scheduledOn: draft.dueOn };
}

/**
 * Switches between recurring and one-off. A date somebody chose is kept (a
 * recurring task without one starts today). With `ownDate` false the date is
 * still the editor's own default, and the default follows the kind: today for
 * a recurring task, none for a one-off task, which then waits under
 * "Irgendwann" instead of turning overdue tomorrow.
 */
export function withKind(draft: TaskDraft, kind: TaskKind, today: IsoDate, ownDate = true): TaskDraft {
  if (kind === draft.kind) return draft;
  const recurring = kind === "recurring";
  const dueOn = ownDate ? (recurring && draft.dueOn === "" ? today : draft.dueOn) : recurring ? today : "";
  return { ...draft, kind, dueOn };
}

/** Picks a preset, or a custom interval once the fields were opened. */
export function withInterval(draft: TaskDraft, interval: Interval, custom: boolean): TaskDraft {
  return {
    ...draft,
    customInterval: custom,
    intervalCount: String(interval.count),
    intervalUnit: interval.unit,
  };
}

/**
 * Who the task concerns: both members (then anyone or one of them can be
 * assigned), or one member alone, who is then also the assignee.
 */
export function withAudience(
  draft: TaskDraft,
  audience: "shared" | number,
  sharedAssigneeId: number | null = null,
): TaskDraft {
  return audience === "shared"
    ? { ...draft, visibility: "shared", assigneeId: sharedAssigneeId }
    : { ...draft, visibility: "personal", assigneeId: audience };
}

/** What is wrong with the draft; empty when it can be sent. */
export function problemsOf(draft: TaskDraft): DraftProblems {
  const problems: DraftProblems = {};
  const title = draft.title.trim();
  if (title === "") problems.title = "Wie heißt die Aufgabe?";
  else if (title.length > MAX_TITLE) {
    problems.title = `Der Titel ist zu lang (höchstens ${MAX_TITLE} Zeichen).`;
  }
  if (draft.note.length > MAX_NOTE) {
    problems.note = `Die Notiz ist zu lang (höchstens ${MAX_NOTE} Zeichen).`;
  }

  const recurring = draft.kind === "recurring";
  if (recurring && intervalOf(draft) === null) {
    problems.interval = `Gib eine ganze Zahl von 1 bis ${MAX_INTERVAL} ein.`;
  }
  if (draft.dueOn === "") {
    if (recurring) problems.dueOn = "Wann ist die Aufgabe das erste Mal fällig?";
  } else if (!isIsoDate(draft.dueOn)) {
    problems.dueOn = "Das ist kein gültiges Datum.";
  } else if (draft.dueOn > LAST_DAY) {
    problems.dueOn = "Das Datum liegt zu weit in der Zukunft.";
  }

  if (draft.visibility === "personal" && draft.assigneeId === null) {
    problems.assigneeId = "Wähle, für wen die Aufgabe ist.";
  }
  return problems;
}

/** The draft as it is sent. Only call it for a draft without problems. */
export function inputOf(draft: TaskDraft): TaskInput {
  const recurring = draft.kind === "recurring";
  return {
    title: draft.title.trim(),
    note: draft.note.trim(),
    roomId: draft.roomId,
    kind: draft.kind,
    interval: recurring ? intervalOf(draft) : null,
    schedule: recurring ? draft.schedule : null,
    dueOn: draft.dueOn === "" ? null : draft.dueOn,
    visibility: draft.visibility,
    assigneeId: draft.assigneeId,
    remind: draft.remind,
  };
}

/**
 * Fields that are one choice to the member. Sent apart, they could combine
 * with what the other phone saved into something nobody chose: a task that is
 * "Nur für mich" for the wrong person, an interval on a one-off task.
 */
const CHOICES: readonly (readonly (keyof TaskInput)[])[] = [
  ["visibility", "assigneeId"],
  ["kind", "interval", "schedule"],
];

/**
 * What the member changed since the editor opened, by what would be saved:
 * only that is sent, so that saving doesn't take back what the other phone
 * changed meanwhile. Of a choice that takes several fields all are sent.
 */
export function changesOf(draft: TaskDraft, initial: TaskDraft): TaskUpdate {
  const [now, before] = [inputOf(draft), inputOf(initial)];
  const changed = (field: keyof TaskInput) =>
    // An interval is an object, compared by what is in it.
    JSON.stringify(now[field]) !== JSON.stringify(before[field]);
  const fields = (Object.keys(now) as (keyof TaskInput)[]).filter((field) =>
    (CHOICES.find((choice) => choice.includes(field)) ?? [field]).some(changed),
  );
  return Object.fromEntries(fields.map((field) => [field, now[field]]));
}

/** Whether two drafts would save the same task: nothing to lose when the editor closes. */
export function sameDraft(a: TaskDraft, b: TaskDraft): boolean {
  return Object.keys(changesOf(a, b)).length === 0;
}
