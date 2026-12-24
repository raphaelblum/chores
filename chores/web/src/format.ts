// Everything the app says about days and intervals, in German. Pure functions
// over calendar days: "today" is always handed in (it is the server's
// `state.today`), never read from the browser's clock.
import type { CompletionKind, Interval, IntervalUnit, IsoDate, Schedule, Task, TaskKind } from "../../shared/api.ts";
import { addDays, diffDays, maxDay, parts, weekday } from "../../shared/dates.ts";
import { nextDue, SOON_DAYS } from "../../shared/schedule.ts";

export { phoneLabel } from "../../shared/phones.ts";

const MONTHS = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];
const MONTHS_SHORT = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

/** How a month is written: in full in a sentence, short in a list row. */
export type DayStyle = "long" | "short";

/** "10. Mai", and "10. Mai 2028" when that isn't this year. */
export function dayLabel(day: IsoDate, today: IsoDate, style: DayStyle = "long"): string {
  const { year, month, day: dayOfMonth } = parts(day);
  const name = (style === "long" ? MONTHS : MONTHS_SHORT)[month - 1];
  const text = `${dayOfMonth}. ${name}`;
  return year === parts(today).year ? text : `${text} ${year}`;
}

/** "Montag" */
export function weekdayName(day: IsoDate): string {
  return WEEKDAYS[weekday(day) - 1]!;
}

/** "Donnerstag, 24. Dezember": the day as a headline. */
export function fullDayLabel(day: IsoDate): string {
  const { month, day: dayOfMonth } = parts(day);
  return `${weekdayName(day)}, ${dayOfMonth}. ${MONTHS[month - 1]}`;
}

/** Past this many days "seit 45 Tagen" says less than the date does. */
const OVERDUE_IN_DAYS = 30;

/**
 * When a task is due, as a list row says it: "heute", "morgen", "in 5 Tagen",
 * "seit 3 Tagen überfällig", "am 10. Mai", "irgendwann".
 */
export function dueLabel(dueOn: IsoDate | null, today: IsoDate, style: DayStyle = "short"): string {
  if (dueOn === null) return "irgendwann";
  const days = diffDays(today, dueOn);
  if (days < -OVERDUE_IN_DAYS) return `seit dem ${dayLabel(dueOn, today, style)} überfällig`;
  if (days < -1) return `seit ${-days} Tagen überfällig`;
  if (days === -1) return "seit gestern überfällig";
  if (days === 0) return "heute";
  if (days === 1) return "morgen";
  if (days === 2) return "übermorgen";
  if (days <= SOON_DAYS) return `in ${days} Tagen`;
  return `am ${dayLabel(dueOn, today, style)}`;
}

/**
 * What a toast adds about the due date: "Fällig morgen". An overdue label says
 * "überfällig" itself: "Seit 3 Tagen überfällig".
 */
export function dueNote(dueOn: IsoDate, today: IsoDate): string {
  const label = dueLabel(dueOn, today);
  return dueOn < today ? capitalize(label) : `Fällig ${label}`;
}

/**
 * The same for a task that moved on: "Wieder fällig in 7 Tagen". Recorded as
 * done long ago, it may be overdue again: "Wieder seit 3 Tagen überfällig".
 */
export function dueAgainNote(dueOn: IsoDate | null, today: IsoDate): string {
  const label = dueLabel(dueOn, today);
  return dueOn !== null && dueOn < today ? `Wieder ${label}` : `Wieder fällig ${label}`;
}

/** The same as a headline of its own: "Heute fällig", "Seit 3 Tagen überfällig". */
export function dueHeadline(dueOn: IsoDate | null, today: IsoDate): string {
  if (dueOn === null) return "Ohne Datum";
  const days = diffDays(today, dueOn);
  const label = dueLabel(dueOn, today, "long");
  if (days < 0) return capitalize(label);
  if (days <= 2) return `${capitalize(label)} fällig`;
  return `Fällig ${label}`;
}

/**
 * The line under the due headline: whatever the headline leaves out. Under a
 * relative one ("Heute fällig") that is the date, under a dated one ("Fällig
 * am 6. Januar") the weekday and how far away it is.
 */
export function dueDetail(dueOn: IsoDate, today: IsoDate): string {
  const days = diffDays(today, dueOn);
  const year = parts(dueOn).year === parts(today).year ? "" : ` ${parts(dueOn).year}`;
  if (days > SOON_DAYS) return `${weekdayName(dueOn)}, in ${days} Tagen`;
  if (days < -OVERDUE_IN_DAYS) return `${weekdayName(dueOn)}, vor ${-days} Tagen`;
  return `${fullDayLabel(dueOn)}${year}`;
}

/** Says that the open occurrence was postponed, and from when; null when it wasn't. */
export function postponedNote(task: Pick<Task, "kind" | "dueOn" | "scheduledOn">, today: IsoDate): string | null {
  const { kind, dueOn, scheduledOn } = task;
  if (kind !== "recurring" || scheduledOn === null || scheduledOn === dueOn) return null;
  return `Verschoben, eigentlich am ${dayLabel(scheduledOn, today)}`;
}

/** A day in the past as the heading of its group: "Heute", "Gestern", "Dienstag, 22. Dezember". */
export function pastDayHeading(day: IsoDate, today: IsoDate): string {
  const days = diffDays(day, today);
  if (days === 0) return "Heute";
  if (days === 1) return "Gestern";
  const { year } = parts(day);
  return year === parts(today).year ? fullDayLabel(day) : `${fullDayLabel(day)} ${year}`;
}

/**
 * A day in the past as a history line says it: "heute", "gestern",
 * "vor 5 Tagen", "am 10. Mai".
 */
export function agoLabel(day: IsoDate, today: IsoDate, style: DayStyle = "long"): string {
  const days = diffDays(day, today);
  if (days === 0) return "heute";
  if (days === 1) return "gestern";
  if (days === 2) return "vorgestern";
  if (days > 2 && days <= 13) return `vor ${days} Tagen`;
  return `am ${dayLabel(day, today, style)}`;
}

/** "wöchentlich", "alle 2 Wochen", "alle 3 Monate", "halbjährlich", "jährlich". */
export function intervalLabel(interval: Interval): string {
  const { count, unit } = interval;
  if (count === 1) return { day: "täglich", week: "wöchentlich", month: "monatlich", year: "jährlich" }[unit];
  if (unit === "month" && count === 6) return "halbjährlich";
  return `alle ${count} ${unitLabel(unit, count)}`;
}

/** The unit as it follows a number: "1 Woche", "3 Wochen". */
export function unitLabel(unit: IntervalUnit, count: number): string {
  const [one, many] = {
    day: ["Tag", "Tage"],
    week: ["Woche", "Wochen"],
    month: ["Monat", "Monate"],
    year: ["Jahr", "Jahre"],
  }[unit];
  return count === 1 ? one! : many!;
}

/** The word in front of a number and its unit: "Jede 1 Woche", "Alle 3 Wochen". */
export function everyWord(unit: IntervalUnit, count: number): string {
  if (count !== 1) return "Alle";
  return { day: "Jeden", week: "Jede", month: "Jeden", year: "Jedes" }[unit];
}

/**
 * The grid of a fixed schedule in words, counted from its first due date:
 * "jeden Montag", "alle 2 Wochen am Montag", "monatlich am 10.", "jährlich am
 * 1. März".
 */
export function fixedScheduleLabel(interval: Interval, anchorOn: IsoDate): string {
  const { month, day } = parts(anchorOn);
  const every = intervalLabel(interval);
  switch (interval.unit) {
    case "day":
      return every;
    case "week": {
      const name = weekdayName(anchorOn);
      return interval.count === 1 ? `jeden ${name}` : `${every} am ${name}`;
    }
    case "month":
      // A month without this day ends the step on its last one (shared/dates.ts).
      return day > 28 ? `${every} am ${day}. (oder am Monatsletzten)` : `${every} am ${day}.`;
    case "year": {
      const date = `${every} am ${day}. ${MONTHS[month - 1]}`;
      return month === 2 && day === 29 ? `${date} (oder am Monatsletzten)` : date;
    }
  }
}

/** What the editor has set up so far, as far as the schedule goes. */
export interface ScheduleDraft {
  kind: TaskKind;
  /** Null while the editor's interval isn't a valid one. */
  interval: Interval | null;
  schedule: Schedule;
  dueOn: IsoDate | null;
  /** See `gridOf` in draft.ts; counted from the due date when left out. */
  grid?: Grid | null;
}

/** Where a fixed schedule stands. */
export interface Grid {
  /** What its dates are counted from. */
  anchorOn: IsoDate;
  /** The day the open occurrence was due before it was postponed. */
  scheduledOn: IsoDate;
}

/**
 * Says in one sentence what was set up: "Fällig am 10. Mai, danach alle
 * 3 Monate ab Erledigung." Null while there is nothing sensible to say.
 */
export function scheduleSentence(setup: ScheduleDraft, today: IsoDate): string | null {
  const { kind, interval, schedule, dueOn } = setup;
  if (kind === "one_off") {
    if (dueOn === null) return "Einmalig, ohne Datum. Steht unter „Irgendwann“, bis es erledigt ist.";
    return `Einmalig, fällig ${dueWords(dueOn, today)}.`;
  }
  if (interval === null || dueOn === null) return null;
  let after = `${intervalLabel(interval)} ab Erledigung`;
  if (schedule === "fixed") {
    const { anchorOn, scheduledOn } = setup.grid ?? { anchorOn: dueOn, scheduledOn: dueOn };
    after = fixedScheduleLabel(interval, anchorOn);
    // Pulled forward from the 31st to the 27th, "danach am 31." would promise
    // the very date it was moved away from.
    if (scheduledOn > dueOn) {
      const next = nextDue({ schedule, interval, anchorOn }, scheduledOn, maxDay(dueOn, today));
      after = `ab dem ${dayLabel(next, today)} ${after}`;
    }
  }
  // "monatlich am 25." brings its own full stop.
  return `Fällig ${dueWords(dueOn, today)}, danach ${after}${after.endsWith(".") ? "" : "."}`;
}

/** "heute", "morgen", "am 10. Mai"; a day that has passed says so. */
function dueWords(dueOn: IsoDate, today: IsoDate): string {
  const days = diffDays(today, dueOn);
  if (days === 0) return "heute";
  if (days === 1) return "morgen";
  const on = `am ${dayLabel(dueOn, today)}`;
  return days < 0 ? `${on} (schon überfällig)` : on;
}

/** How late the editor's example is done. */
const EXAMPLE_DAYS_LATE = 3;

/**
 * What a schedule means, shown on the task being set up: done three days
 * late, when is it due again? The two schedules answer differently, and that
 * difference is the whole choice. A task that is overdue by more than that is
 * done today at the earliest.
 */
export function scheduleExample(
  schedule: Schedule,
  interval: Interval,
  dueOn: IsoDate,
  today: IsoDate,
  grid: Grid = { anchorOn: dueOn, scheduledOn: dueOn },
): string {
  const doneOn = maxDay(addDays(dueOn, EXAMPLE_DAYS_LATE), today);
  const next = nextDue({ schedule, interval, anchorOn: grid.anchorOn }, grid.scheduledOn, doneOn);
  const done = doneOn === today ? "Erst heute erledigt?" : `Erst am ${dayLabel(doneOn, today)} erledigt?`;
  return schedule === "fixed"
    ? `${done} Trotzdem wieder fällig am ${dayLabel(next, today)}.`
    : `${done} Dann wieder fällig am ${dayLabel(next, today)}.`;
}

export function completionLabel(kind: CompletionKind): string {
  return kind === "done" ? "erledigt" : "übersprungen";
}

/** "Annas", "Max’": whose something is. */
export function possessive(name: string): string {
  return /[sßxz]$/i.test(name) ? `${name}’` : `${name}s`;
}

/**
 * The letter in a member's avatar. When both names start alike, two letters
 * tell them apart ("An", "Al").
 */
export function initialOf(name: string, otherName?: string): string {
  const letters = Array.from(name.trim());
  const first = (letters[0] ?? "?").toLocaleUpperCase("de");
  if (otherName === undefined) return first;
  const otherFirst = (Array.from(otherName.trim())[0] ?? "").toLocaleUpperCase("de");
  if (first !== otherFirst || letters.length < 2) return first;
  return first + letters[1]!.toLocaleLowerCase("de");
}

/** "1 Aufgabe", "3 Aufgaben" */
export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase("de") + text.slice(1);
}
