import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  agoLabel,
  countLabel,
  dayLabel,
  dueAgainNote,
  dueDetail,
  dueHeadline,
  dueLabel,
  dueNote,
  everyWord,
  fixedScheduleLabel,
  fullDayLabel,
  initialOf,
  intervalLabel,
  pastDayHeading,
  phoneLabel,
  possessive,
  postponedNote,
  scheduleSentence,
  scheduleExample,
  unitLabel,
} from "./format.ts";

const TODAY = "2027-05-10"; // a Monday

test("a day is written with its month, and with the year when it isn't this one", () => {
  assert.equal(dayLabel("2027-05-10", TODAY), "10. Mai");
  assert.equal(dayLabel("2027-12-01", TODAY), "1. Dezember");
  assert.equal(dayLabel("2027-12-01", TODAY, "short"), "1. Dez.");
  assert.equal(dayLabel("2028-03-01", TODAY), "1. März 2028");
  assert.equal(dayLabel("2026-09-30", TODAY, "short"), "30. Sept. 2026");
});

test("the headline of a day names its weekday", () => {
  assert.equal(fullDayLabel("2027-05-10"), "Montag, 10. Mai");
  assert.equal(fullDayLabel("2026-12-24"), "Donnerstag, 24. Dezember");
});

test("due labels around today", () => {
  assert.equal(dueLabel(TODAY, TODAY), "heute");
  assert.equal(dueLabel("2027-05-11", TODAY), "morgen");
  assert.equal(dueLabel("2027-05-12", TODAY), "übermorgen");
  assert.equal(dueLabel("2027-05-15", TODAY), "in 5 Tagen");
  assert.equal(dueLabel("2027-05-17", TODAY), "in 7 Tagen");
});

test("past the week a due label names the date", () => {
  assert.equal(dueLabel("2027-05-18", TODAY), "am 18. Mai");
  assert.equal(dueLabel("2027-09-01", TODAY), "am 1. Sept.");
  assert.equal(dueLabel("2027-09-01", TODAY, "long"), "am 1. September");
  assert.equal(dueLabel("2028-01-05", TODAY), "am 5. Jan. 2028");
});

test("overdue labels count the days, and name the date once that says more", () => {
  assert.equal(dueLabel("2027-05-09", TODAY), "seit gestern überfällig");
  assert.equal(dueLabel("2027-05-07", TODAY), "seit 3 Tagen überfällig");
  assert.equal(dueLabel("2027-04-10", TODAY), "seit 30 Tagen überfällig");
  assert.equal(dueLabel("2027-04-09", TODAY), "seit dem 9. Apr. überfällig");
  assert.equal(dueLabel("2026-11-02", TODAY, "long"), "seit dem 2. November 2026 überfällig");
});

test("a toast never says that something is due and overdue in one breath", () => {
  assert.equal(dueNote("2027-05-11", TODAY), "Fällig morgen");
  assert.equal(dueNote(TODAY, TODAY), "Fällig heute");
  assert.equal(dueNote("2027-05-07", TODAY), "Seit 3 Tagen überfällig");
  assert.equal(dueAgainNote("2027-05-17", TODAY), "Wieder fällig in 7 Tagen");
  assert.equal(dueAgainNote("2027-05-07", TODAY), "Wieder seit 3 Tagen überfällig");
  assert.equal(dueAgainNote("2027-05-09", TODAY), "Wieder seit gestern überfällig");
});

test("a task without a date is due someday", () => {
  assert.equal(dueLabel(null, TODAY), "irgendwann");
  assert.equal(dueHeadline(null, TODAY), "Ohne Datum");
});

test("the due headline reads as a sentence start", () => {
  assert.equal(dueHeadline(TODAY, TODAY), "Heute fällig");
  assert.equal(dueHeadline("2027-05-11", TODAY), "Morgen fällig");
  assert.equal(dueHeadline("2027-05-12", TODAY), "Übermorgen fällig");
  assert.equal(dueHeadline("2027-05-15", TODAY), "Fällig in 5 Tagen");
  assert.equal(dueHeadline("2027-08-01", TODAY), "Fällig am 1. August");
  assert.equal(dueHeadline("2027-05-07", TODAY), "Seit 3 Tagen überfällig");
  assert.equal(dueHeadline("2027-05-09", TODAY), "Seit gestern überfällig");
});

test("days in the past", () => {
  assert.equal(agoLabel(TODAY, TODAY), "heute");
  assert.equal(agoLabel("2027-05-09", TODAY), "gestern");
  assert.equal(agoLabel("2027-05-08", TODAY), "vorgestern");
  assert.equal(agoLabel("2027-05-05", TODAY), "vor 5 Tagen");
  assert.equal(agoLabel("2027-04-27", TODAY), "vor 13 Tagen");
  assert.equal(agoLabel("2027-04-26", TODAY), "am 26. April");
  assert.equal(agoLabel("2026-05-10", TODAY, "short"), "am 10. Mai 2026");
});

test("the history's days are headed by name, then by date, with the year when it isn't this one", () => {
  assert.equal(pastDayHeading(TODAY, TODAY), "Heute");
  assert.equal(pastDayHeading("2027-05-09", TODAY), "Gestern");
  assert.equal(pastDayHeading("2027-05-08", TODAY), "Samstag, 8. Mai");
  assert.equal(pastDayHeading("2026-12-24", TODAY), "Donnerstag, 24. Dezember 2026");
});

test("a linked phone is named after its action", () => {
  assert.equal(phoneLabel("mobile_app_pixel_8"), "Pixel 8");
  assert.equal(phoneLabel("mobile_app_annas_iphone"), "Annas iPhone");
});

test("interval labels", () => {
  assert.equal(intervalLabel({ count: 1, unit: "day" }), "täglich");
  assert.equal(intervalLabel({ count: 3, unit: "day" }), "alle 3 Tage");
  assert.equal(intervalLabel({ count: 1, unit: "week" }), "wöchentlich");
  assert.equal(intervalLabel({ count: 2, unit: "week" }), "alle 2 Wochen");
  assert.equal(intervalLabel({ count: 1, unit: "month" }), "monatlich");
  assert.equal(intervalLabel({ count: 3, unit: "month" }), "alle 3 Monate");
  assert.equal(intervalLabel({ count: 6, unit: "month" }), "halbjährlich");
  assert.equal(intervalLabel({ count: 1, unit: "year" }), "jährlich");
  assert.equal(intervalLabel({ count: 2, unit: "year" }), "alle 2 Jahre");
});

test("units follow their number", () => {
  assert.equal(unitLabel("week", 1), "Woche");
  assert.equal(unitLabel("week", 4), "Wochen");
  assert.equal(unitLabel("year", 1), "Jahr");
  assert.equal(unitLabel("day", 10), "Tage");
});

test("the word before an interval agrees with its unit", () => {
  const units = ["day", "week", "month", "year"] as const;
  assert.deepEqual(units.map((unit) => `${everyWord(unit, 1)} ${unitLabel(unit, 1)}`), [
    "Jeden Tag",
    "Jede Woche",
    "Jeden Monat",
    "Jedes Jahr",
  ]);
  assert.equal(everyWord("month", 3), "Alle");
});

test("a fixed schedule is named by the day it keeps", () => {
  assert.equal(fixedScheduleLabel({ count: 1, unit: "day" }, TODAY), "täglich");
  assert.equal(fixedScheduleLabel({ count: 1, unit: "week" }, TODAY), "jeden Montag");
  assert.equal(fixedScheduleLabel({ count: 2, unit: "week" }, "2027-05-14"), "alle 2 Wochen am Freitag");
  assert.equal(fixedScheduleLabel({ count: 3, unit: "week" }, TODAY), "alle 3 Wochen am Montag");
  assert.equal(fixedScheduleLabel({ count: 1, unit: "month" }, TODAY), "monatlich am 10.");
  assert.equal(fixedScheduleLabel({ count: 3, unit: "month" }, TODAY), "alle 3 Monate am 10.");
  assert.equal(fixedScheduleLabel({ count: 6, unit: "month" }, TODAY), "halbjährlich am 10.");
  assert.equal(
    fixedScheduleLabel({ count: 1, unit: "month" }, "2027-05-31"),
    "monatlich am 31. (oder am Monatsletzten)",
  );
  assert.equal(fixedScheduleLabel({ count: 1, unit: "year" }, "2027-03-01"), "jährlich am 1. März");
  assert.equal(fixedScheduleLabel({ count: 2, unit: "year" }, "2027-03-01"), "alle 2 Jahre am 1. März");
  assert.equal(
    fixedScheduleLabel({ count: 1, unit: "year" }, "2028-02-29"),
    "jährlich am 29. Februar (oder am Monatsletzten)",
  );
});

test("the editor's line says what was set up", () => {
  assert.equal(
    scheduleSentence(
      { kind: "recurring", interval: { count: 3, unit: "month" }, schedule: "after_completion", dueOn: "2027-06-10" },
      TODAY,
    ),
    "Fällig am 10. Juni, danach alle 3 Monate ab Erledigung.",
  );
  assert.equal(
    scheduleSentence(
      { kind: "recurring", interval: { count: 1, unit: "week" }, schedule: "fixed", dueOn: TODAY },
      TODAY,
    ),
    "Fällig heute, danach jeden Montag.",
  );
  assert.equal(
    scheduleSentence(
      { kind: "recurring", interval: { count: 1, unit: "year" }, schedule: "fixed", dueOn: "2027-05-11" },
      TODAY,
    ),
    "Fällig morgen, danach jährlich am 11. Mai.",
  );
  assert.equal(
    scheduleSentence(
      { kind: "recurring", interval: { count: 1, unit: "month" }, schedule: "after_completion", dueOn: "2027-05-01" },
      TODAY,
    ),
    "Fällig am 1. Mai (schon überfällig), danach monatlich ab Erledigung.",
  );
});

test("a postponed task's line and example keep to the grid it returns to", () => {
  const weekly = { count: 1, unit: "week" } as const;
  // Every Monday, this one postponed to Wednesday.
  assert.equal(
    scheduleSentence(
      { kind: "recurring", interval: weekly, schedule: "fixed", dueOn: "2027-05-12", grid: { anchorOn: TODAY, scheduledOn: TODAY } },
      TODAY,
    ),
    "Fällig am 12. Mai, danach jeden Montag.",
  );
  assert.equal(
    scheduleExample("fixed", weekly, "2027-05-12", TODAY, { anchorOn: TODAY, scheduledOn: TODAY }),
    "Erst am 15. Mai erledigt? Trotzdem wieder fällig am 17. Mai.",
  );
});

test("a task pulled forward isn't promised for the date it was moved from", () => {
  const monthly = { count: 1, unit: "month" } as const;
  const grid = { anchorOn: "2027-03-31", scheduledOn: "2027-05-31" };
  assert.equal(
    scheduleSentence({ kind: "recurring", interval: monthly, schedule: "fixed", dueOn: "2027-05-27", grid }, TODAY),
    "Fällig am 27. Mai, danach ab dem 30. Juni monatlich am 31. (oder am Monatsletzten).",
  );
  assert.equal(
    scheduleExample("fixed", monthly, "2027-05-27", TODAY, grid),
    "Erst am 30. Mai erledigt? Trotzdem wieder fällig am 30. Juni.",
  );
});

test("the editor's line ends with one full stop, also after a day of the month", () => {
  assert.equal(
    scheduleSentence(
      { kind: "recurring", interval: { count: 1, unit: "month" }, schedule: "fixed", dueOn: "2027-05-25" },
      TODAY,
    ),
    "Fällig am 25. Mai, danach monatlich am 25.",
  );
});

test("a postponed occurrence says when it was scheduled", () => {
  const task = { kind: "recurring", dueOn: "2027-05-12", scheduledOn: TODAY } as const;
  assert.equal(postponedNote(task, TODAY), "Verschoben, eigentlich am 10. Mai");
  assert.equal(postponedNote({ ...task, dueOn: TODAY }, TODAY), null);
  assert.equal(postponedNote({ ...task, kind: "one_off" }, TODAY), null);
});

test("the editor's line for a one-off task", () => {
  assert.equal(
    scheduleSentence({ kind: "one_off", interval: null, schedule: "after_completion", dueOn: "2027-05-20" }, TODAY),
    "Einmalig, fällig am 20. Mai.",
  );
  assert.equal(
    scheduleSentence({ kind: "one_off", interval: null, schedule: "after_completion", dueOn: null }, TODAY),
    "Einmalig, ohne Datum. Steht unter „Irgendwann“, bis es erledigt ist.",
  );
});

test("the editor's line stays silent while the interval or the date is missing", () => {
  assert.equal(
    scheduleSentence({ kind: "recurring", interval: null, schedule: "fixed", dueOn: TODAY }, TODAY),
    null,
  );
  assert.equal(
    scheduleSentence(
      { kind: "recurring", interval: { count: 1, unit: "week" }, schedule: "fixed", dueOn: null },
      TODAY,
    ),
    null,
  );
});

test("whose tasks: the genitive of a name", () => {
  assert.equal(possessive("Anna"), "Annas");
  assert.equal(possessive("Ben"), "Bens");
  assert.equal(possessive("Jonas"), "Jonas’");
  assert.equal(possessive("Max"), "Max’");
  assert.equal(possessive("Fritz"), "Fritz’");
});

test("an avatar shows the first letter, two when both names start alike", () => {
  assert.equal(initialOf("anna"), "A");
  assert.equal(initialOf(" Örjan "), "Ö");
  assert.equal(initialOf("Anna", "Ben"), "A");
  assert.equal(initialOf("Anna", "alex"), "An");
  assert.equal(initialOf("ALEX", "Anna"), "Al");
  assert.equal(initialOf("A", "Anna"), "A");
  assert.equal(initialOf(""), "?");
});

test("counts agree with their noun", () => {
  assert.equal(countLabel(1, "Aufgabe", "Aufgaben"), "1 Aufgabe");
  assert.equal(countLabel(3, "Aufgabe", "Aufgaben"), "3 Aufgaben");
});

test("the example shows where the two schedules differ", () => {
  const quarterly = { count: 3, unit: "month" } as const;
  assert.equal(
    scheduleExample("after_completion", quarterly, TODAY, TODAY),
    "Erst am 13. Mai erledigt? Dann wieder fällig am 13. August.",
  );
  assert.equal(
    scheduleExample("fixed", quarterly, TODAY, TODAY),
    "Erst am 13. Mai erledigt? Trotzdem wieder fällig am 10. August.",
  );
  assert.equal(
    scheduleExample("fixed", { count: 1, unit: "week" }, TODAY, TODAY),
    "Erst am 13. Mai erledigt? Trotzdem wieder fällig am 17. Mai.",
  );
  assert.equal(
    scheduleExample("after_completion", { count: 1, unit: "year" }, "2027-12-30", TODAY),
    "Erst am 2. Januar 2028 erledigt? Dann wieder fällig am 2. Januar 2029.",
  );
});

test("the line under the due headline adds what the headline leaves out", () => {
  assert.equal(dueDetail(TODAY, TODAY), "Montag, 10. Mai");
  assert.equal(dueDetail("2027-05-07", TODAY), "Freitag, 7. Mai");
  assert.equal(dueDetail("2027-05-17", TODAY), "Montag, 17. Mai");
  assert.equal(dueDetail("2027-05-18", TODAY), "Dienstag, in 8 Tagen");
  assert.equal(dueDetail("2028-05-10", TODAY), "Mittwoch, in 366 Tagen");
  assert.equal(dueDetail("2027-04-09", TODAY), "Freitag, vor 31 Tagen");
  assert.equal(dueDetail("2026-12-31", "2027-01-02"), "Donnerstag, 31. Dezember 2026");
});

test("the example of a task that is long overdue is done today", () => {
  const quarterly = { count: 3, unit: "month" } as const;
  assert.equal(
    scheduleExample("after_completion", quarterly, "2027-04-20", TODAY),
    "Erst heute erledigt? Dann wieder fällig am 10. August.",
  );
  assert.equal(
    scheduleExample("fixed", quarterly, "2027-04-20", TODAY),
    "Erst heute erledigt? Trotzdem wieder fällig am 20. Juli.",
  );
  // Three days late is today: said as "heute", not as a date.
  assert.equal(
    scheduleExample("fixed", { count: 1, unit: "week" }, "2027-05-07", TODAY),
    "Erst heute erledigt? Trotzdem wieder fällig am 14. Mai.",
  );
});
