// Calendar days without a time: everything Chores schedules is due on a day,
// never at an hour. A day travels as `YYYY-MM-DD`, which also sorts and
// compares correctly as plain text. The arithmetic runs on UTC so that no
// daylight-saving shift can move a day.

/** A calendar day, `YYYY-MM-DD`. */
export type IsoDate = string;

export type IntervalUnit = "day" | "week" | "month" | "year";

/** "Every `count` `unit`s": `{ count: 3, unit: "month" }` is quarterly. */
export interface Interval {
  count: number;
  unit: IntervalUnit;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Whether the text is a day that exists: `2027-02-30` is not. */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string") return false;
  const found = ISO_DATE.exec(value);
  if (!found) return false;
  const date = new Date(Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])));
  return toIso(date) === value;
}

function fromIso(day: IsoDate): Date {
  const found = ISO_DATE.exec(day);
  if (!found) throw new Error(`Not a day: ${day}`);
  return new Date(Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])));
}

function toIso(date: Date): IsoDate {
  return date.toISOString().slice(0, 10);
}

/** The year, month (1–12) and day of the month. */
export function parts(day: IsoDate): { year: number; month: number; day: number } {
  const date = fromIso(day);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** Monday is 1, Sunday is 7. */
export function weekday(day: IsoDate): number {
  return fromIso(day).getUTCDay() || 7;
}

export function addDays(day: IsoDate, count: number): IsoDate {
  return toIso(new Date(fromIso(day).getTime() + count * DAY_MS));
}

/**
 * The same day of the month `count` months on. A month that is too short ends
 * the step on its last day: 31 January plus one month is 28 (or 29) February.
 */
export function addMonths(day: IsoDate, count: number): IsoDate {
  const from = parts(day);
  const first = new Date(Date.UTC(from.year, from.month - 1 + count, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(from.day, lastDay));
  return toIso(first);
}

/** One interval step, or several: `times` multiplies the interval. */
export function addInterval(day: IsoDate, interval: Interval, times = 1): IsoDate {
  const count = interval.count * times;
  switch (interval.unit) {
    case "day":
      return addDays(day, count);
    case "week":
      return addDays(day, count * 7);
    case "month":
      return addMonths(day, count);
    case "year":
      return addMonths(day, count * 12);
  }
}

/** Days from `from` to `to`; negative when `to` is the earlier day. */
export function diffDays(from: IsoDate, to: IsoDate): number {
  return Math.round((fromIso(to).getTime() - fromIso(from).getTime()) / DAY_MS);
}

/** The later of two days. */
export function maxDay(a: IsoDate, b: IsoDate): IsoDate {
  return a >= b ? a : b;
}

/**
 * The calendar day it is at `now` in a time zone (`Europe/Vienna`). Without a
 * zone it is the day of the machine's own clock.
 */
export function dayIn(now: Date, timeZone?: string): IsoDate {
  // The Canadian locale writes a date as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** The time of day at `now` in a time zone, as `HH:MM` on a 24-hour clock. */
export function timeIn(now: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}
