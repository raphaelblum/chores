// What several tests need: a household to work on, a task with every field
// filled in, and a look at how a request was refused.
import type { DatabaseSync } from "node:sqlite";
import type { ApiError, Task, TaskInput } from "../shared/api.ts";
import type { Clock } from "./clock.ts";
import { openDb } from "./db.ts";
import { HttpError } from "./http.ts";
import { listMembers, setUpMembers } from "./members.ts";
import { createTask, listTasks } from "./tasks.ts";

/** A fresh database with the members Anna and Ben. */
export function household(): { db: DatabaseSync; anna: number; ben: number } {
  const db = openDb(":memory:");
  setUpMembers(db, { names: ["Anna", "Ben"] });
  const [anna, ben] = listMembers(db);
  return { db, anna: anna!.id, ben: ben!.id };
}

/** A weekly shared task due on 10 May 2027, a Monday. */
export function taskInput(changes: Partial<TaskInput> = {}): TaskInput {
  return {
    title: "Bad putzen",
    note: "",
    roomId: null,
    kind: "recurring",
    interval: { count: 1, unit: "week" },
    schedule: "after_completion",
    dueOn: "2027-05-10",
    visibility: "shared",
    assigneeId: null,
    remind: true,
    ...changes,
  };
}

export function oneOff(changes: Partial<TaskInput> = {}): TaskInput {
  return taskInput({
    title: "Regal aufhängen",
    kind: "one_off",
    interval: null,
    schedule: null,
    dueOn: null,
    ...changes,
  });
}

/** Creates a task and returns it as the page would see it. */
export function addTask(db: DatabaseSync, clock: Clock, input: TaskInput = taskInput()): Task {
  createTask(db, clock, input);
  return listTasks(db).reduce((a, b) => (a.id > b.id ? a : b));
}

/** The status and body a call is refused with. */
export function refusal(fn: () => unknown): ApiError & { status: number } {
  try {
    fn();
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, ...err.payload };
    throw err;
  }
  throw new Error("nothing was refused");
}
