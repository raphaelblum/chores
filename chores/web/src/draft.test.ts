import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Task } from "../../shared/api.ts";
import {
  changesOf,
  draftOf,
  gridOf,
  inputOf,
  intervalOf,
  newDraft,
  problemsOf,
  sameDraft,
  withAudience,
  withInterval,
  withKind,
} from "./draft.ts";

const TODAY = "2027-05-10";

const TASK: Task = {
  id: 7,
  title: "Hebeanlage putzen",
  note: "Handschuhe im Regal links",
  roomId: 5,
  kind: "recurring",
  interval: { count: 1, unit: "year" },
  schedule: "fixed",
  anchorOn: "2027-06-01",
  dueOn: "2027-06-01",
  scheduledOn: "2027-06-01",
  visibility: "personal",
  assigneeId: 2,
  remind: false,
  createdAt: "2027-01-01T08:00:00.000Z",
  lastDone: null,
  lastEntryId: null,
};

test("a new task is weekly from completion, due today, shared and open to either", () => {
  const draft = newDraft(TODAY);
  assert.deepEqual(inputOf({ ...draft, title: "Bad putzen" }), {
    title: "Bad putzen",
    note: "",
    roomId: null,
    kind: "recurring",
    interval: { count: 1, unit: "week" },
    schedule: "after_completion",
    dueOn: TODAY,
    visibility: "shared",
    assigneeId: null,
    remind: true,
  });
  assert.equal(draft.customInterval, false);
});

test("a suggestion prefills the draft", () => {
  const draft = newDraft(TODAY, {
    title: "Rauchmelder testen",
    interval: { count: 1, unit: "year" },
    roomId: 3,
  });
  assert.equal(draft.title, "Rauchmelder testen");
  assert.deepEqual(intervalOf(draft), { count: 1, unit: "year" });
  assert.equal(draft.roomId, 3);
  assert.equal(draft.dueOn, TODAY);
});

test("an interval that is no preset opens the custom fields", () => {
  assert.equal(newDraft(TODAY, { interval: { count: 5, unit: "day" } }).customInterval, true);
  assert.equal(draftOf({ ...TASK, interval: { count: 2, unit: "year" } }).customInterval, true);
});

test("editing a task sends back what it had", () => {
  assert.deepEqual(inputOf(draftOf(TASK)), {
    title: TASK.title,
    note: TASK.note,
    roomId: 5,
    kind: "recurring",
    interval: { count: 1, unit: "year" },
    schedule: "fixed",
    dueOn: "2027-06-01",
    visibility: "personal",
    assigneeId: 2,
    remind: false,
  });
});

test("a fixed schedule keeps its grid until the date, the interval or the schedule changes", () => {
  const postponed: Task = { ...TASK, dueOn: "2027-06-04" };
  const draft = draftOf(postponed);
  const kept = { anchorOn: "2027-06-01", scheduledOn: "2027-06-01" };
  const from = (day: string) => ({ anchorOn: day, scheduledOn: day });
  assert.deepEqual(gridOf({ ...draft, title: "Hebeanlage reinigen" }, postponed), kept);
  assert.deepEqual(gridOf({ ...draft, dueOn: "2027-06-08" }, postponed), from("2027-06-08"));
  assert.deepEqual(gridOf({ ...draft, intervalCount: "2" }, postponed), from("2027-06-04"));
  assert.deepEqual(gridOf({ ...draft, schedule: "after_completion" }, postponed), from("2027-06-04"));
  assert.deepEqual(gridOf(newDraft(TODAY), null), from(TODAY));
  assert.equal(gridOf({ ...draft, dueOn: "" }, postponed), null);
});

test("only what was changed is sent", () => {
  const initial = draftOf(TASK);
  assert.deepEqual(changesOf(initial, initial), {});
  assert.deepEqual(changesOf({ ...initial, title: " Hebeanlage reinigen " }, initial), {
    title: "Hebeanlage reinigen",
  });
  assert.deepEqual(changesOf({ ...initial, note: "", roomId: null }, initial), { note: "", roomId: null });
  assert.deepEqual(changesOf({ ...initial, dueOn: "2027-06-02" }, initial), { dueOn: "2027-06-02" });
});

test("an interval is compared by its value, however it was entered", () => {
  const initial = draftOf(TASK);
  assert.deepEqual(changesOf(withInterval(initial, { count: 1, unit: "year" }, true), initial), {});
  assert.deepEqual(changesOf({ ...initial, intervalCount: "2" }, initial), {
    kind: "recurring",
    interval: { count: 2, unit: "year" },
    schedule: "fixed",
  });
});

test("a task made one-off sends that it has no interval and schedule any more", () => {
  const initial = draftOf(TASK);
  assert.deepEqual(changesOf(withKind(initial, "one_off", TODAY), initial), {
    kind: "one_off",
    interval: null,
    schedule: null,
  });
});

test("who sees a task and whose it is are sent together, whichever was changed", () => {
  const shared = draftOf({ ...TASK, visibility: "shared" });
  assert.deepEqual(changesOf(withAudience(shared, 2), shared), { visibility: "personal", assigneeId: 2 });
  // Only the assignee is new; the other phone may have made the task personal meanwhile.
  assert.deepEqual(changesOf({ ...shared, assigneeId: 1 }, shared), { visibility: "shared", assigneeId: 1 });
  const personal = draftOf(TASK);
  assert.deepEqual(changesOf(withAudience(personal, "shared", 2), personal), {
    visibility: "shared",
    assigneeId: 2,
  });
});

test("kind, interval and schedule are sent together, whichever was changed", () => {
  const initial = draftOf(TASK);
  const yearly = { count: 1, unit: "year" };
  assert.deepEqual(changesOf({ ...initial, schedule: "after_completion" }, initial), {
    kind: "recurring",
    interval: yearly,
    schedule: "after_completion",
  });
  const oneOff = draftOf({ ...TASK, kind: "one_off", interval: null, schedule: null, anchorOn: null });
  assert.deepEqual(changesOf(withKind(oneOff, "recurring", TODAY), oneOff), {
    kind: "recurring",
    interval: { count: 1, unit: "week" },
    schedule: "after_completion",
  });
});

test("a one-off task is sent without interval and schedule, and may go without a date", () => {
  const draft = withKind({ ...newDraft(TODAY), title: "Paket abholen", dueOn: "" }, "one_off", TODAY);
  const input = inputOf(draft);
  assert.equal(input.kind, "one_off");
  assert.equal(input.interval, null);
  assert.equal(input.schedule, null);
  assert.equal(input.dueOn, null);
  assert.deepEqual(problemsOf(draft), {});
});

test("a new one-off task starts without a date", () => {
  assert.equal(newDraft(TODAY, { kind: "one_off" }).dueOn, "");
});

test("making a task recurring gives it today as its first date, and keeps one that is set", () => {
  const oneOff = draftOf({ ...TASK, kind: "one_off", interval: null, schedule: null, anchorOn: null, dueOn: null });
  assert.equal(withKind(oneOff, "recurring", TODAY).dueOn, TODAY);
  assert.equal(withKind({ ...oneOff, dueOn: "2027-07-01" }, "recurring", TODAY).dueOn, "2027-07-01");
  assert.deepEqual(intervalOf(withKind(oneOff, "recurring", TODAY)), { count: 1, unit: "week" });
});

test("while the date is still the editor's default, it follows the kind", () => {
  const fresh = newDraft(TODAY);
  const oneOff = withKind(fresh, "one_off", TODAY, false);
  assert.equal(oneOff.dueOn, "");
  assert.equal(withKind(oneOff, "recurring", TODAY, false).dueOn, TODAY);
  // A date somebody chose stays, whatever the kind.
  const chosen = { ...fresh, dueOn: "2027-06-01" };
  assert.equal(withKind(chosen, "one_off", TODAY).dueOn, "2027-06-01");
});

test("surrounding blanks are not part of the title or the note", () => {
  const input = inputOf({ ...newDraft(TODAY), title: "  Bad putzen ", note: " \n" });
  assert.equal(input.title, "Bad putzen");
  assert.equal(input.note, "");
});

test("a title is required and limited", () => {
  assert.equal(problemsOf(newDraft(TODAY)).title, "Wie heißt die Aufgabe?");
  assert.equal(problemsOf({ ...newDraft(TODAY), title: "   " }).title, "Wie heißt die Aufgabe?");
  assert.equal(problemsOf({ ...newDraft(TODAY), title: "x".repeat(120) }).title, undefined);
  assert.equal(
    problemsOf({ ...newDraft(TODAY), title: "x".repeat(121) }).title,
    "Der Titel ist zu lang (höchstens 120 Zeichen).",
  );
});

test("a note is limited", () => {
  const draft = { ...newDraft(TODAY), title: "Bad putzen", note: "x".repeat(2001) };
  assert.equal(problemsOf(draft).note, "Die Notiz ist zu lang (höchstens 2000 Zeichen).");
});

test("a custom interval has to be a whole number from 1 to 365", () => {
  const base = { ...newDraft(TODAY), title: "Bad putzen", customInterval: true };
  for (const bad of ["", "0", "-2", "1.5", "abc", "366", "1e2"]) {
    assert.equal(intervalOf({ ...base, intervalCount: bad }), null, bad);
    assert.equal(
      problemsOf({ ...base, intervalCount: bad }).interval,
      "Gib eine ganze Zahl von 1 bis 365 ein.",
      bad,
    );
  }
  assert.deepEqual(intervalOf({ ...base, intervalCount: " 10 ", intervalUnit: "day" }), {
    count: 10,
    unit: "day",
  });
  assert.equal(problemsOf({ ...base, intervalCount: "365" }).interval, undefined);
});

test("a broken interval doesn't matter for a one-off task", () => {
  const draft = { ...newDraft(TODAY, { kind: "one_off" }), title: "Paket abholen", intervalCount: "" };
  assert.deepEqual(problemsOf(draft), {});
});

test("a recurring task needs a first date that exists", () => {
  const base = { ...newDraft(TODAY), title: "Bad putzen" };
  assert.equal(problemsOf({ ...base, dueOn: "" }).dueOn, "Wann ist die Aufgabe das erste Mal fällig?");
  assert.equal(problemsOf({ ...base, dueOn: "2027-02-30" }).dueOn, "Das ist kein gültiges Datum.");
  assert.equal(problemsOf({ ...base, dueOn: "3000-01-01" }).dueOn, "Das Datum liegt zu weit in der Zukunft.");
  assert.equal(problemsOf({ ...base, dueOn: "2027-02-28" }).dueOn, undefined);
});

test("a personal task belongs to its member; a shared one keeps the assignee it is given", () => {
  const draft = newDraft(TODAY);
  const personal = withAudience(draft, 2);
  assert.equal(personal.visibility, "personal");
  assert.equal(personal.assigneeId, 2);
  const shared = withAudience(personal, "shared");
  assert.equal(shared.visibility, "shared");
  assert.equal(shared.assigneeId, null);
  assert.equal(withAudience(personal, "shared", 1).assigneeId, 1);
});

test("a personal task without a member is refused", () => {
  const draft = { ...newDraft(TODAY), title: "Bad putzen", visibility: "personal" as const };
  assert.equal(problemsOf(draft).assigneeId, "Wähle, für wen die Aufgabe ist.");
});

test("picking a preset closes the custom fields, and the other way round", () => {
  const custom = withInterval(newDraft(TODAY), { count: 10, unit: "day" }, true);
  assert.equal(custom.customInterval, true);
  assert.deepEqual(intervalOf(custom), { count: 10, unit: "day" });
  const preset = withInterval(custom, { count: 1, unit: "year" }, false);
  assert.equal(preset.customInterval, false);
  assert.deepEqual(intervalOf(preset), { count: 1, unit: "year" });
});

test("a draft counts as unchanged when it would save the same task", () => {
  const draft = draftOf(TASK);
  assert.equal(sameDraft(draft, { ...draft, title: `${TASK.title}  ` }), true);
  assert.equal(sameDraft(draft, { ...draft, customInterval: true }), true);
  assert.equal(sameDraft(draft, { ...draft, remind: true }), false);
  assert.equal(sameDraft(draft, { ...draft, title: "Hebeanlage reinigen" }), false);
});
