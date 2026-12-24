import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Task } from "../../shared/api.ts";
import {
  groupByDue,
  groupByRoom,
  isAssignedTo,
  isShown,
  othersPersonalCount,
  searchTasks,
  shownTasks,
  type Viewer,
} from "./tasks.ts";

const ANNA = 1;
const BEN = 2;
const TODAY = "2027-05-10";

let nextId = 1;
function task(over: Partial<Task>): Task {
  return {
    id: nextId++,
    title: "Bad putzen",
    note: "",
    roomId: null,
    kind: "recurring",
    interval: { count: 1, unit: "week" },
    schedule: "after_completion",
    anchorOn: TODAY,
    dueOn: TODAY,
    visibility: "shared",
    assigneeId: null,
    remind: true,
    createdAt: "2027-01-01T08:00:00.000Z",
    lastDone: null,
    lastEntryId: null,
    scheduledOn: TODAY,
    ...over,
  };
}

const sharedEither = task({ title: "shared, either" });
const sharedAnna = task({ title: "shared, Anna", assigneeId: ANNA });
const sharedBen = task({ title: "shared, Ben", assigneeId: BEN });
const personalAnna = task({ title: "personal, Anna", visibility: "personal", assigneeId: ANNA });
const personalBen = task({ title: "personal, Ben", visibility: "personal", assigneeId: BEN });
const ALL = [sharedEither, sharedAnna, sharedBen, personalAnna, personalBen];

const titles = (tasks: Task[]) => tasks.map((t) => t.title);
const anna = (over: Partial<Viewer> = {}): Viewer => ({
  activeId: ANNA,
  filter: "all",
  showOther: false,
  ...over,
});

test("by default a member sees all shared tasks and their own personal ones", () => {
  assert.deepEqual(titles(shownTasks(ALL, anna())), [
    "shared, either",
    "shared, Anna",
    "shared, Ben",
    "personal, Anna",
  ]);
  assert.deepEqual(titles(shownTasks(ALL, { activeId: BEN, filter: "all", showOther: false })), [
    "shared, either",
    "shared, Anna",
    "shared, Ben",
    "personal, Ben",
  ]);
});

test("the checkbox adds the other member's personal tasks", () => {
  assert.deepEqual(titles(shownTasks(ALL, anna({ showOther: true }))), titles(ALL));
});

test("'Meine' keeps what is assigned to the member or to either", () => {
  assert.deepEqual(titles(shownTasks(ALL, anna({ filter: "mine" }))), [
    "shared, either",
    "shared, Anna",
    "personal, Anna",
  ]);
});

test("'Meine' never shows the other member's tasks, checkbox or not", () => {
  assert.deepEqual(
    titles(shownTasks(ALL, anna({ filter: "mine", showOther: true }))),
    titles(shownTasks(ALL, anna({ filter: "mine" }))),
  );
  assert.equal(isShown(personalBen, anna({ filter: "mine", showOther: true })), false);
  assert.equal(isShown(sharedBen, anna({ filter: "mine" })), false);
});

test("'either' counts as assigned to both", () => {
  assert.equal(isAssignedTo(sharedEither, ANNA), true);
  assert.equal(isAssignedTo(sharedEither, BEN), true);
  assert.equal(isAssignedTo(sharedBen, ANNA), false);
});

test("the checkbox knows how many tasks it would bring", () => {
  assert.equal(othersPersonalCount(ALL, ANNA), 1);
  assert.equal(othersPersonalCount([sharedBen, personalAnna], ANNA), 0);
});

test("tasks are grouped by how soon they are due", () => {
  const groups = groupByDue(
    [
      task({ title: "later", dueOn: "2027-05-18" }),
      task({ title: "someday", kind: "one_off", interval: null, schedule: null, anchorOn: null, dueOn: null }),
      task({ title: "today", dueOn: TODAY }),
      task({ title: "week end", dueOn: "2027-05-17" }),
      task({ title: "tomorrow", dueOn: "2027-05-11" }),
      task({ title: "yesterday", dueOn: "2027-05-09" }),
    ],
    TODAY,
  );
  assert.deepEqual(
    groups.map((group) => [group.status, titles(group.tasks)]),
    [
      ["overdue", ["yesterday"]],
      ["today", ["today"]],
      ["soon", ["tomorrow", "week end"]],
      ["later", ["later"]],
      ["someday", ["someday"]],
    ],
  );
});

test("empty groups are left out", () => {
  const groups = groupByDue([task({ dueOn: "2027-06-01" })], TODAY);
  assert.deepEqual(
    groups.map((group) => group.status),
    ["later"],
  );
  assert.deepEqual(groupByDue([], TODAY), []);
});

test("within a group the longest overdue comes first, the same day goes by title", () => {
  const [overdue] = groupByDue(
    [
      task({ title: "Zimmer lüften", dueOn: "2027-05-08" }),
      task({ title: "Übertöpfe leeren", dueOn: "2027-05-08" }),
      task({ title: "Auto waschen", dueOn: "2027-05-08" }),
      task({ title: "Müll", dueOn: "2027-05-01" }),
    ],
    TODAY,
  );
  assert.deepEqual(titles(overdue!.tasks), ["Müll", "Auto waschen", "Übertöpfe leeren", "Zimmer lüften"]);
});

const KITCHEN = { id: 1, name: "Küche" };
const CELLAR = { id: 2, name: "Keller" };

test("tasks are grouped by room in the household's order, those without one last", () => {
  const groups = groupByRoom(
    [
      task({ title: "no room" }),
      task({ title: "cellar", roomId: 2 }),
      task({ title: "kitchen, later", roomId: 1, dueOn: "2027-06-01" }),
      task({ title: "kitchen, soon", roomId: 1 }),
      task({ title: "room is gone", roomId: 9 }),
    ],
    [KITCHEN, { id: 3, name: "Bad" }, CELLAR],
  );
  assert.deepEqual(
    groups.map((group) => [group.room?.name ?? null, titles(group.tasks)]),
    [
      ["Küche", ["kitchen, soon", "kitchen, later"]],
      ["Keller", ["cellar"]],
      [null, ["no room", "room is gone"]],
    ],
  );
});

test("the search looks through title, note and room", () => {
  const tasks = [
    task({ title: "Hebeanlage putzen", roomId: 2 }),
    task({ title: "Filter tauschen", note: "Unter der Spüle", roomId: 1 }),
    task({ title: "Straße kehren" }),
  ];
  const found = (query: string) => titles(searchTasks(tasks, [KITCHEN, CELLAR], query));
  assert.deepEqual(found("HEBE"), ["Hebeanlage putzen"]);
  assert.deepEqual(found("spüle"), ["Filter tauschen"]);
  assert.deepEqual(found("kuche"), ["Filter tauschen"]);
  assert.deepEqual(found("strasse"), ["Straße kehren"]);
  assert.deepEqual(found("keller putzen"), ["Hebeanlage putzen"]);
  assert.deepEqual(found("keller filter"), []);
  assert.deepEqual(found("  "), titles(tasks));
});
