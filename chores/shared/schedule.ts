// When a recurring task falls due again (SPEC "Falling due"). Pure functions
// over calendar days, shared by the server, which moves the due date, and the
// page, which previews it.
import { addInterval, diffDays, maxDay, type Interval, type IsoDate } from "./dates.ts";

/**
 * How the next due date follows from a completion:
 *
 * - `after_completion`: one interval after the day it was done. Doing it late
 *   pushes the next occurrence back by as much; this is what maintenance wants
 *   ("the filter was cleaned on 10 May, so again around 10 August").
 * - `fixed`: on a fixed grid of dates, one interval apart, counted from the
 *   anchor ("every Monday", "every 1 March"). Doing it late doesn't move the
 *   grid.
 */
export type Schedule = "after_completion" | "fixed";

export const SCHEDULES: readonly Schedule[] = ["after_completion", "fixed"];

export interface Recurrence {
  schedule: Schedule;
  interval: Interval;
  /** The first due date of a fixed schedule; its grid is counted from here. */
  anchorOn: IsoDate;
}

/**
 * The due date after an occurrence is completed (or skipped) on `doneOn`.
 * `scheduledOn` is the day that occurrence was due as the schedule had it,
 * before anyone postponed it.
 *
 * A fixed schedule lands on the first grid date after both the day it was done
 * and the day it was scheduled for. That gives one open occurrence at a time:
 * three missed Mondays don't pile up, and a task done on Sunday for Monday is
 * next due the Monday after, not tomorrow. Postponing doesn't change this in
 * either direction: a task pulled forward from the 31st to the 27th and done
 * then is next due on the 31st of the month after, not four days later.
 */
export function nextDue(recurrence: Recurrence, scheduledOn: IsoDate, doneOn: IsoDate): IsoDate {
  if (recurrence.schedule === "after_completion") {
    return addInterval(doneOn, recurrence.interval);
  }
  return firstSlotAfter(recurrence, maxDay(scheduledOn, doneOn));
}

/** The first date on a fixed schedule's grid that lies after `day`. */
export function firstSlotAfter(
  recurrence: Pick<Recurrence, "interval" | "anchorOn">,
  day: IsoDate,
): IsoDate {
  const { interval, anchorOn } = recurrence;
  if (anchorOn > day) return anchorOn;

  // Every slot is counted from the anchor rather than from the slot before
  // it, so a monthly task anchored on the 31st returns to the 31st after a
  // short month instead of drifting to the 28th for good.
  const slot = (index: number) => addInterval(anchorOn, interval, index);

  // A guess that can't overshoot (no step is longer than this many days),
  // then single steps up to the first slot past the day.
  const longestStep = { day: 1, week: 7, month: 31, year: 366 }[interval.unit] * interval.count;
  let index = Math.max(0, Math.floor(diffDays(anchorOn, day) / longestStep));
  while (slot(index) <= day) index += 1;
  return slot(index);
}

/** Where a due date stands relative to today, as the start screen groups it. */
export type DueStatus = "overdue" | "today" | "soon" | "later" | "someday";

/** A task due within this many days counts as due soon ("Diese Woche"). */
export const SOON_DAYS = 7;

export function dueStatus(dueOn: IsoDate | null, today: IsoDate): DueStatus {
  if (dueOn === null) return "someday";
  const days = diffDays(today, dueOn);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  return days <= SOON_DAYS ? "soon" : "later";
}
