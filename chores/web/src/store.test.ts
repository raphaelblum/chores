// The promises of the store: the screen shows what the server last said, a
// failure is said in German and changes nothing, and a slow read never wins
// over a newer write.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Completion, State, Task, TaskInput } from "../../shared/api.ts";
import { api as serverApi, ApiFailure, NO_CONNECTION } from "./api.ts";
import { activeMember, createStore, type Store } from "./store.ts";

const ANNA = { id: 1, name: "Anna", position: 0 as const, notifyService: null, notifyBroken: false };
const BEN = { id: 2, name: "Ben", position: 1 as const, notifyService: null, notifyBroken: false };

const TASK: Task = {
  id: 7,
  title: "Bad putzen",
  note: "",
  roomId: null,
  kind: "recurring",
  interval: { count: 1, unit: "week" },
  schedule: "after_completion",
  anchorOn: "2027-05-08",
  dueOn: "2027-05-08",
  scheduledOn: "2027-05-08",
  visibility: "shared",
  assigneeId: null,
  remind: true,
  createdAt: "2027-01-01T08:00:00.000Z",
  lastDone: null,
  lastEntryId: 30,
};

function stateWith(over: Partial<State> = {}): State {
  return {
    today: "2027-05-10",
    members: [ANNA, BEN],
    rooms: [{ id: 1, name: "Küche" }],
    tasks: [TASK],
    settings: { reminderTime: "08:00" },
    homeAssistant: true,
    version: "0.1.0",
    ...over,
  };
}

const COMPLETION: Completion = {
  id: 31,
  taskId: 7,
  taskTitle: "Bad putzen",
  taskKind: "recurring",
  taskDeleted: false,
  kind: "done",
  memberId: 2,
  doneOn: "2027-05-10",
  at: "2027-05-10T09:00:00.000Z",
  undoable: true,
};

/** Every endpoint fails unless a test says what it answers. */
function fakeApi(over: Partial<typeof serverApi>): typeof serverApi {
  const refuse = (name: string) => () => Promise.reject(new Error(`unexpected call: ${name}`));
  const all = Object.fromEntries(Object.keys(serverApi).map((name) => [name, refuse(name)]));
  return { ...(all as unknown as typeof serverApi), ...over };
}

/** A store that has read `state` and whose device is Ben's. */
async function loaded(over: Partial<typeof serverApi>, state = stateWith()): Promise<Store> {
  const store = createStore({ api: fakeApi({ state: async () => state, ...over }), wait: async () => {} });
  await store.actions.refresh();
  store.chooseMember(BEN.id);
  return store;
}

/** A promise that is settled by hand, to put answers in a chosen order. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

test("the first read fills the state", async () => {
  const store = createStore({ api: fakeApi({ state: async () => stateWith() }) });
  assert.equal(store.get().state, null);
  await store.actions.refresh();
  assert.equal(store.get().state?.today, "2027-05-10");
  assert.equal(store.get().loadError, null);
});

test("a first read that fails says why, and the next one clears it", async () => {
  let fail = true;
  const store = createStore({
    api: fakeApi({
      state: async () => {
        if (fail) throw new ApiFailure(0, NO_CONNECTION);
        return stateWith();
      },
    }),
  });
  await store.actions.refresh();
  assert.equal(store.get().loadError, NO_CONNECTION);
  assert.equal(store.get().state, null);
  fail = false;
  await store.actions.refresh();
  assert.equal(store.get().loadError, null);
  assert.ok(store.get().state);
});

test("a background read that fails keeps what is shown and stays quiet", async () => {
  let fail = false;
  const store = createStore({
    api: fakeApi({
      state: async () => {
        if (fail) throw new ApiFailure(0, NO_CONNECTION);
        return stateWith();
      },
    }),
  });
  await store.actions.refresh();
  fail = true;
  await store.actions.refresh();
  assert.equal(store.get().offline, true);
  assert.ok(store.get().state);
  assert.equal(store.get().toast, null);
  fail = false;
  await store.actions.refresh();
  assert.equal(store.get().offline, false);
});

test("an old read that fails late doesn't undo a newer one that arrived", async () => {
  let fail!: (err: Error) => void;
  let reads = 0;
  const store = createStore({
    api: fakeApi({
      state: () =>
        ++reads === 2 ? new Promise<State>((_, reject) => (fail = reject)) : Promise.resolve(stateWith()),
    }),
  });
  await store.actions.refresh();
  const old = store.actions.refresh();
  await store.actions.refresh();
  fail(new ApiFailure(0, NO_CONNECTION));
  await old;
  assert.equal(store.get().offline, false);
});

test("a read that changes nothing keeps the same state object", async () => {
  const store = createStore({ api: fakeApi({ state: async () => stateWith() }) });
  await store.actions.refresh();
  const first = store.get().state;
  let renders = 0;
  store.subscribe(() => (renders += 1));
  await store.actions.refresh();
  assert.equal(store.get().state, first);
  assert.equal(renders, 0);
});

test("the device's member is only valid while the household has them", async () => {
  const store = createStore({ api: fakeApi({ state: async () => stateWith() }) });
  await store.actions.refresh();
  assert.equal(activeMember(store.get()), null);
  store.chooseMember(2);
  assert.equal(activeMember(store.get())?.name, "Ben");
  store.chooseMember(99);
  assert.equal(activeMember(store.get()), null);
});

test("the device that sets the household up becomes its first member", async () => {
  const store = createStore({
    api: fakeApi({
      state: async () => stateWith({ members: [], tasks: [] }),
      setup: async () => stateWith({ tasks: [] }),
    }),
  });
  await store.actions.refresh();
  const outcome = await store.actions.setup(["Anna", "Ben"]);
  assert.equal(outcome.ok, true);
  assert.equal(activeMember(store.get())?.name, "Anna");
});

test("a household the other phone set up first is adopted, and this device still has to pick", async () => {
  const store = createStore({
    api: fakeApi({
      state: async () => stateWith({ members: [], tasks: [] }),
      setup: async () => {
        throw new ApiFailure(409, "Der Haushalt ist schon eingerichtet.", {}, stateWith());
      },
    }),
  });
  await store.actions.refresh();
  const outcome = await store.actions.setup(["Anna", "Ben"]);
  assert.equal(outcome.ok, false);
  assert.equal(store.get().state?.members.length, 2);
  assert.equal(activeMember(store.get()), null);
  assert.equal(store.get().toast?.text, "Der Haushalt ist schon eingerichtet.");
});

test("completing sends the active member and the occurrence the page was showing", async () => {
  const sent: unknown[] = [];
  const after = stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-17" }] });
  const store = await loaded({
    completeTask: async (id, input) => {
      sent.push([id, input]);
      return { state: after, completion: COMPLETION };
    },
  });
  const outcome = await store.actions.completeTask(TASK);
  assert.deepEqual(sent, [[7, { memberId: 2, dueOn: "2027-05-08", lastEntryId: 30 }]]);
  assert.equal(outcome.ok, true);
  assert.equal(store.get().state, after);
  assert.equal(store.get().leaving.size, 0);
});

test("completing offers to take it back, and that takes the entry back", async () => {
  const undone: number[] = [];
  const store = await loaded({
    completeTask: async () => ({
      state: stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-17" }] }),
      completion: COMPLETION,
    }),
    undoCompletion: async (id) => {
      undone.push(id);
      return stateWith();
    },
  });
  await store.actions.completeTask(TASK);
  const toast = store.get().toast;
  assert.equal(toast?.text, "Erledigt: Bad putzen");
  assert.equal(toast?.detail, "Wieder fällig in 7 Tagen");
  assert.equal(toast?.action?.label, "Rückgängig");

  toast!.action!.run();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(undone, [31]);
  assert.equal(store.get().state?.tasks[0]?.dueOn, "2027-05-08");
  assert.equal(store.get().toast?.text, "Zurückgenommen: Bad putzen");
});

test("a task recorded as done long ago may be overdue again, and the toast says so", async () => {
  const store = await loaded({
    completeTask: async () => ({
      state: stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-07" }] }),
      completion: { ...COMPLETION, doneOn: "2027-04-30" },
    }),
  });
  await store.actions.completeTask(TASK, "2027-04-30");
  assert.equal(store.get().toast?.detail, "Wieder seit 3 Tagen überfällig");
});

test("a one-off task that is done has no next date to announce", async () => {
  const store = await loaded({
    completeTask: async () => ({ state: stateWith({ tasks: [] }), completion: COMPLETION }),
  });
  await store.actions.completeTask(TASK);
  assert.equal(store.get().toast?.detail, undefined);
});

test("completing on an earlier day sends that day", async () => {
  let sent: unknown;
  const store = await loaded({
    completeTask: async (_id, input) => {
      sent = input;
      return { state: stateWith(), completion: COMPLETION };
    },
  });
  await store.actions.completeTask(TASK, "2027-05-09");
  assert.deepEqual(sent, { memberId: 2, dueOn: "2027-05-08", lastEntryId: 30, doneOn: "2027-05-09" });
});

test("a row is on its way out while the request runs", async () => {
  const answer = deferred<{ state: State; completion: Completion }>();
  const store = await loaded({ completeTask: () => answer.promise });
  const running = store.actions.completeTask(TASK);
  assert.equal(store.get().leaving.get(7), "done");
  answer.resolve({ state: stateWith({ tasks: [] }), completion: COMPLETION });
  await running;
  assert.equal(store.get().leaving.size, 0);
});

test("a 409 adopts the state it carries and shows the server's words", async () => {
  const theirs = stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-17" }] });
  const store = await loaded({
    completeTask: async () => {
      throw new ApiFailure(409, "Das hat gerade schon jemand erledigt.", {}, theirs);
    },
  });
  const outcome = await store.actions.completeTask(TASK);
  assert.equal(outcome.ok, false);
  assert.equal(store.get().state, theirs);
  assert.equal(store.get().toast?.text, "Das hat gerade schon jemand erledigt.");
  assert.equal(store.get().toast?.tone, "error");
  assert.equal(store.get().toast?.action, undefined);
  assert.equal(store.get().leaving.size, 0);
});

test("a request that doesn't arrive says so and leaves everything as it was", async () => {
  const store = await loaded({
    completeTask: async () => {
      throw new ApiFailure(0, NO_CONNECTION);
    },
  });
  const before = store.get().state;
  const outcome = await store.actions.completeTask(TASK);
  assert.equal(outcome.ok, false);
  assert.equal(store.get().toast?.text, "Keine Verbindung zum Server.");
  assert.equal(store.get().state, before);
  assert.equal(store.get().leaving.size, 0);
});

const NEW_TASK: TaskInput = {
  title: "Paket abholen",
  note: "",
  roomId: null,
  kind: "one_off",
  interval: null,
  schedule: null,
  dueOn: null,
  visibility: "shared",
  assigneeId: null,
  remind: true,
};
const CREATED: Task = { ...TASK, ...NEW_TASK, id: 8, anchorOn: null, scheduledOn: null, lastEntryId: null };

test("a new task whose answer was lost is found again instead of being reported as failed", async () => {
  let created = 0;
  const store = await loaded({
    state: async () => stateWith({ tasks: created ? [TASK, CREATED] : [TASK] }),
    createTask: async () => {
      created += 1;
      throw new ApiFailure(0, NO_CONNECTION);
    },
  });
  const outcome = await store.actions.createTask(NEW_TASK);
  assert.equal(outcome.ok, true);
  assert.equal(store.get().state?.tasks.length, 2);
});

test("trying again after a lost answer doesn't create the task twice", async () => {
  let created = 0;
  let reachable = true;
  const store = await loaded({
    state: async () => {
      if (!reachable) throw new ApiFailure(0, NO_CONNECTION);
      return stateWith({ tasks: created ? [TASK, CREATED] : [TASK] });
    },
    createTask: async () => {
      created += 1;
      reachable = false;
      throw new ApiFailure(0, NO_CONNECTION);
    },
  });
  assert.equal((await store.actions.createTask(NEW_TASK)).ok, false);
  reachable = true;
  assert.equal((await store.actions.createTask(NEW_TASK)).ok, true);
  assert.equal(created, 1);
});

test("a task that never arrived is sent again", async () => {
  let tries = 0;
  const store = await loaded({
    createTask: async () => {
      if (++tries === 1) throw new ApiFailure(0, NO_CONNECTION);
      return stateWith({ tasks: [TASK, CREATED] });
    },
  });
  assert.equal((await store.actions.createTask(NEW_TASK)).ok, false);
  assert.equal((await store.actions.createTask(NEW_TASK)).ok, true);
  assert.equal(tries, 2);
});

test("the same task can be created twice on purpose", async () => {
  let created = 0;
  const store = await loaded({
    createTask: async () => {
      created += 1;
      return stateWith({ tasks: [TASK, CREATED] });
    },
  });
  await store.actions.createTask(NEW_TASK);
  await store.actions.createTask(NEW_TASK);
  assert.equal(created, 2);
});

test("a write whose answer was lost reads the state again", async () => {
  const after = stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-17" }] });
  let reads = 0;
  const store = await loaded({
    state: async () => (++reads === 1 ? stateWith() : after),
    completeTask: async () => {
      throw new ApiFailure(0, NO_CONNECTION);
    },
  });
  await store.actions.completeTask(TASK);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(store.get().state, after);
});

test("a refused date is said in a toast when there is no form left to show it", async () => {
  const store = await loaded({
    postponeTask: async () => {
      throw new ApiFailure(422, "Das Datum darf nicht in der Vergangenheit liegen.", {
        to: "Das Datum darf nicht in der Vergangenheit liegen.",
      });
    },
  });
  await store.actions.postponeTask(TASK, "2027-05-09");
  assert.equal(store.get().toast?.text, "Das Datum darf nicht in der Vergangenheit liegen.");
});

test("a task that vanished from under the member is explained as far as the history tells", async () => {
  const explained = async (taskHistory: typeof serverApi.taskHistory) => {
    const store = await loaded({ taskHistory });
    await store.actions.explainGone(TASK);
    return [store.get().toast?.text, store.get().toast?.detail];
  };
  assert.deepEqual(await explained(async () => [COMPLETION]), ["Schon erledigt: Bad putzen", "von Ben"]);
  assert.deepEqual(await explained(async () => [{ ...COMPLETION, taskDeleted: true }]), [
    "Gelöscht: Bad putzen",
    undefined,
  ]);
  assert.deepEqual(await explained(async () => []), ["Gelöscht: Bad putzen", undefined]);
  assert.deepEqual(await explained(() => Promise.reject(new ApiFailure(0, NO_CONNECTION))), [
    "Nicht mehr offen: Bad putzen",
    "Erledigt oder gelöscht",
  ]);
});

test("a task that is gone is read off the list again", async () => {
  let reads = 0;
  const store = await loaded({
    state: async () => {
      reads += 1;
      return reads === 1 ? stateWith() : stateWith({ tasks: [] });
    },
    deleteTask: async () => {
      throw new ApiFailure(404, "Diese Aufgabe gibt es nicht mehr.");
    },
  });
  await store.actions.deleteTask(TASK);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(store.get().toast?.text, "Diese Aufgabe gibt es nicht mehr.");
  assert.deepEqual(store.get().state?.tasks, []);
});

test("a 422 that names fields goes to the form, not into a toast", async () => {
  const store = await loaded({
    createTask: async () => {
      throw new ApiFailure(422, "Titel fehlt.", { title: "Titel fehlt." });
    },
  });
  const outcome = await store.actions.createTask({
    title: "",
    note: "",
    roomId: null,
    kind: "one_off",
    interval: null,
    schedule: null,
    dueOn: null,
    visibility: "shared",
    assigneeId: null,
    remind: true,
  });
  assert.equal(outcome.ok, false);
  assert.deepEqual(!outcome.ok && outcome.fields, { title: "Titel fehlt." });
  assert.equal(store.get().toast, null);
});

test("after a 422 the state is read again: what the form offered may be gone", async () => {
  let reads = 0;
  const store = await loaded({
    state: async () => {
      reads += 1;
      return reads === 1 ? stateWith() : stateWith({ rooms: [] });
    },
    updateTask: async () => {
      throw new ApiFailure(422, "Diesen Bereich gibt es nicht mehr.", {
        roomId: "Diesen Bereich gibt es nicht mehr.",
      });
    },
  });
  const outcome = await store.actions.updateTask(7, {
    title: "Bad putzen",
    note: "",
    roomId: 1,
    kind: "one_off",
    interval: null,
    schedule: null,
    dueOn: null,
    visibility: "shared",
    assigneeId: null,
    remind: true,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(!outcome.ok && outcome.fields, { roomId: "Diesen Bereich gibt es nicht mehr." });
  assert.deepEqual(store.get().state?.rooms, []);
});

test("a 422 without fields is shown as a toast", async () => {
  const store = await loaded({
    testNotification: async () => {
      throw new ApiFailure(422, "Kein Handy verknüpft.");
    },
  });
  await store.actions.testNotification(2);
  assert.equal(store.get().toast?.text, "Kein Handy verknüpft.");
});

test("a slow read never overwrites the answer of a newer write", async () => {
  const slowRead = deferred<State>();
  let reads = 0;
  const written = stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-17" }] });
  const store = await loaded({
    state: () => (++reads === 1 ? Promise.resolve(stateWith()) : slowRead.promise),
    completeTask: async () => ({ state: written, completion: COMPLETION }),
  });

  const reading = store.actions.refresh();
  await store.actions.completeTask(TASK);
  // The read started before the write and brings what was true back then.
  slowRead.resolve(stateWith());
  await reading;
  assert.equal(store.get().state, written);
});

test("skipping is recorded for the active member and can be taken back", async () => {
  let sent: unknown;
  const store = await loaded({
    skipTask: async (_id, input) => {
      sent = input;
      return {
        state: stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-17" }] }),
        completion: { ...COMPLETION, kind: "skipped" },
      };
    },
  });
  await store.actions.skipTask(TASK);
  assert.deepEqual(sent, { memberId: 2, dueOn: "2027-05-08", lastEntryId: 30 });
  assert.equal(store.get().toast?.text, "Übersprungen: Bad putzen");
  assert.equal(store.get().toast?.action?.label, "Rückgängig");
});

test("postponing sends the occurrence shown and the new date", async () => {
  let sent: unknown;
  const store = await loaded({
    postponeTask: async (_id, input) => {
      sent = input;
      return stateWith({ tasks: [{ ...TASK, dueOn: "2027-05-11" }] });
    },
  });
  await store.actions.postponeTask(TASK, "2027-05-11");
  assert.deepEqual(sent, { dueOn: "2027-05-08", lastEntryId: 30, to: "2027-05-11" });
  assert.equal(store.get().toast?.text, "Verschoben: Bad putzen");
  assert.equal(store.get().toast?.detail, "Fällig morgen");
});

test("a postponement can be taken back, to the date from before", async () => {
  const sent: unknown[] = [];
  const store = await loaded({
    postponeTask: async (_id, input) => {
      sent.push(input);
      return stateWith({ tasks: [{ ...TASK, dueOn: input.to }] });
    },
  });
  await store.actions.postponeTask(TASK, "2027-05-11");
  assert.equal(store.get().toast?.action?.label, "Rückgängig");
  store.get().toast!.action!.run();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent[1], { dueOn: "2027-05-11", lastEntryId: 30, to: "2027-05-08", undo: true });
  assert.equal(store.get().state?.tasks[0]?.dueOn, "2027-05-08");
  assert.equal(store.get().toast?.text, "Zurückgenommen: Bad putzen");
});

test("a task without a date is not postponed but scheduled", async () => {
  const someday = {
    ...TASK,
    kind: "one_off" as const,
    interval: null,
    schedule: null,
    anchorOn: null,
    dueOn: null,
    lastEntryId: null,
  };
  let sent: unknown;
  const store = await loaded({
    postponeTask: async (_id, input) => {
      sent = input;
      return stateWith({ tasks: [{ ...someday, dueOn: "2027-05-10" }] });
    },
  });
  await store.actions.postponeTask(someday, "2027-05-10");
  assert.deepEqual(sent, { dueOn: null, lastEntryId: null, to: "2027-05-10" });
  assert.equal(store.get().toast?.text, "Eingeplant: Bad putzen");
  assert.equal(store.get().toast?.detail, "Fällig heute");
});

test("deleting offers to bring the task back", async () => {
  const restored: number[] = [];
  const store = await loaded({
    deleteTask: async () => stateWith({ tasks: [] }),
    restoreTask: async (id) => {
      restored.push(id);
      return stateWith();
    },
  });
  await store.actions.deleteTask(TASK);
  assert.deepEqual(store.get().state?.tasks, []);
  assert.equal(store.get().toast?.text, "Gelöscht: Bad putzen");
  store.get().toast!.action!.run();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(restored, [7]);
  assert.equal(store.get().state?.tasks.length, 1);
});

test("without an active member nothing is completed in anybody's name", async () => {
  let called = false;
  const store = createStore({
    api: fakeApi({
      state: async () => stateWith(),
      completeTask: async () => {
        called = true;
        return { state: stateWith(), completion: COMPLETION };
      },
    }),
    wait: async () => {},
  });
  await store.actions.refresh();
  const outcome = await store.actions.completeTask(TASK);
  assert.equal(outcome.ok, false);
  assert.equal(called, false);
});

test("creating a room answers with the room that is new", async () => {
  const store = await loaded({
    createRoom: async () =>
      stateWith({
        rooms: [
          { id: 1, name: "Küche" },
          { id: 8, name: "Garage" },
        ],
      }),
  });
  const outcome = await store.actions.createRoom(" Garage ");
  assert.deepEqual(outcome.ok && outcome.value, { id: 8, name: "Garage" });
});

test("a toast is only dismissed by its own timer while it is still the one shown", async () => {
  const store = await loaded({});
  store.notify("Eins");
  const first = store.get().toast!.id;
  store.notify("Zwei");
  store.dismissToast(first);
  assert.equal(store.get().toast?.text, "Zwei");
  store.dismissToast();
  assert.equal(store.get().toast, null);
});
