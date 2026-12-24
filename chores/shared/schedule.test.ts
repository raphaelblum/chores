import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, addMonths, addInterval, dayIn, diffDays, isIsoDate, timeIn, weekday } from "./dates.ts";
import { dueStatus, firstSlotAfter, nextDue, type Recurrence } from "./schedule.ts";

test("a day has to exist to be a day", () => {
  assert.equal(isIsoDate("2027-02-28"), true);
  assert.equal(isIsoDate("2028-02-29"), true);
  assert.equal(isIsoDate("2027-02-29"), false);
  assert.equal(isIsoDate("2027-2-9"), false);
  assert.equal(isIsoDate("2027-13-01"), false);
  assert.equal(isIsoDate(20270228), false);
  assert.equal(isIsoDate(null), false);
});

test("days are added across months, years and the change of clocks", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-27", 2), "2027-03-29");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  assert.equal(diffDays("2027-03-27", "2027-03-29"), 2);
  assert.equal(diffDays("2027-03-29", "2027-03-27"), -2);
});

test("a month step ends on the last day of a month that is too short", () => {
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2027-01-31", 2), "2027-03-31");
  assert.equal(addMonths("2027-11-15", 3), "2028-02-15");
  assert.equal(addInterval("2028-02-29", { count: 1, unit: "year" }), "2029-02-28");
  assert.equal(addInterval("2027-05-10", { count: 2, unit: "week" }), "2027-05-24");
});

test("Monday is the first day of the week", () => {
  assert.equal(weekday("2026-12-21"), 1);
  assert.equal(weekday("2026-12-27"), 7);
});

test("the day and the time are read in the household's time zone", () => {
  const lateEvening = new Date("2026-12-24T23:30:00Z");
  assert.equal(dayIn(lateEvening, "Europe/Vienna"), "2026-12-25");
  assert.equal(timeIn(lateEvening, "Europe/Vienna"), "00:30");
  assert.equal(dayIn(lateEvening, "UTC"), "2026-12-24");
  assert.equal(timeIn(new Date("2026-07-01T06:05:00Z"), "Europe/Vienna"), "08:05");
});

const quarterly: Recurrence = {
  schedule: "after_completion",
  interval: { count: 3, unit: "month" },
  anchorOn: "2027-01-10",
};

test("counted from completion, the next date is one interval after the day it was done", () => {
  assert.equal(nextDue(quarterly, "2027-01-10", "2027-01-10"), "2027-04-10");
  // Done late, the next one moves back with it.
  assert.equal(nextDue(quarterly, "2027-01-10", "2027-02-01"), "2027-05-01");
  // Done early, it comes forward.
  assert.equal(nextDue(quarterly, "2027-01-10", "2027-01-02"), "2027-04-02");
});

const mondays: Recurrence = {
  schedule: "fixed",
  interval: { count: 1, unit: "week" },
  anchorOn: "2027-01-04",
};

test("on a fixed schedule the next date stays on the grid", () => {
  // Done on the day.
  assert.equal(nextDue(mondays, "2027-01-04", "2027-01-04"), "2027-01-11");
  // Done two days late: still the next Monday.
  assert.equal(nextDue(mondays, "2027-01-04", "2027-01-06"), "2027-01-11");
  // Done the day before: the Monday after the one it was done for.
  assert.equal(nextDue(mondays, "2027-01-11", "2027-01-10"), "2027-01-18");
});

test("missed occurrences of a fixed schedule don't pile up", () => {
  // Three weeks late: one completion, and the next Monday is the next one.
  assert.equal(nextDue(mondays, "2027-01-04", "2027-01-27"), "2027-02-01");
  // Done on a later Monday: that Monday is done, so the one after.
  assert.equal(nextDue(mondays, "2027-01-04", "2027-01-25"), "2027-02-01");
});

test("a postponed occurrence returns to the grid afterwards", () => {
  // Monday's task was postponed to Thursday and done then.
  assert.equal(nextDue(mondays, "2027-01-04", "2027-01-07"), "2027-01-11");
  // Postponed past the next Monday and done then: the Monday after that.
  assert.equal(nextDue(mondays, "2027-01-04", "2027-01-12"), "2027-01-18");
});

test("an occurrence pulled forward doesn't come back for the date it was done for", () => {
  const monthEnd: Recurrence = {
    schedule: "fixed",
    interval: { count: 1, unit: "month" },
    anchorOn: "2026-10-31",
  };
  // Scheduled for 31 December, moved to the 27th and done on the 27th.
  assert.equal(nextDue(monthEnd, "2026-12-31", "2026-12-27"), "2027-01-31");
});

test("a monthly grid anchored on the 31st returns to the 31st", () => {
  const monthEnd: Recurrence = {
    schedule: "fixed",
    interval: { count: 1, unit: "month" },
    anchorOn: "2027-01-31",
  };
  assert.equal(nextDue(monthEnd, "2027-01-31", "2027-01-31"), "2027-02-28");
  assert.equal(nextDue(monthEnd, "2027-02-28", "2027-02-28"), "2027-03-31");
  assert.equal(nextDue(monthEnd, "2027-03-31", "2027-04-02"), "2027-04-30");
});

test("the first slot after a day before the anchor is the anchor", () => {
  assert.equal(firstSlotAfter(mondays, "2026-12-01"), "2027-01-04");
  assert.equal(firstSlotAfter(mondays, "2027-01-04"), "2027-01-11");
});

test("the grid is found from far away as well", () => {
  const daily: Recurrence = {
    schedule: "fixed",
    interval: { count: 2, unit: "day" },
    anchorOn: "2020-01-01",
  };
  const found = firstSlotAfter(daily, "2027-06-15");
  assert.equal(diffDays("2020-01-01", found) % 2, 0);
  assert.ok(found > "2027-06-15" && found <= "2027-06-17");

  const yearly: Recurrence = {
    schedule: "fixed",
    interval: { count: 1, unit: "year" },
    anchorOn: "2020-02-29",
  };
  assert.equal(firstSlotAfter(yearly, "2027-02-28"), "2028-02-29");
  assert.equal(firstSlotAfter(yearly, "2027-02-27"), "2027-02-28");
});

test("a due date is overdue, today, soon, later or open-ended", () => {
  const today = "2027-05-10";
  assert.equal(dueStatus("2027-05-09", today), "overdue");
  assert.equal(dueStatus("2027-05-10", today), "today");
  assert.equal(dueStatus("2027-05-17", today), "soon");
  assert.equal(dueStatus("2027-05-18", today), "later");
  assert.equal(dueStatus(null, today), "someday");
});
