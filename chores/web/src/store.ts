// The app's state outside of React: the one `State` the server sends, who this
// device is, the toast, and the actions that change things. Every action calls
// the API and adopts the state that comes back, so the screen never shows
// something the server doesn't have.
//
// Rules every action follows:
// - A failure is announced as a toast, in the server's German words ("Keine
//   Verbindung zum Server." when it could not be reached), and the state stays
//   what the server last said. The one exception is a 422 that names fields:
//   that is for the form to show, next to the fields, and comes back in the
//   outcome.
// - A 409 carries the current state; it is adopted before the toast shows.
// - Completing, skipping and postponing send the due date and the latest
//   history entry the page was showing.
import type {
  Completion,
  IsoDate,
  Member,
  MemberInput,
  Room,
  Settings,
  State,
  Task,
  TaskInput,
  TaskUpdate,
} from "../../shared/api.ts";
import { api as serverApi, ApiFailure, message, type FieldErrors } from "./api.ts";
import { dueAgainNote, dueLabel } from "./format.ts";
import { createGate } from "./latest.ts";
import { isId, recall, remember } from "./storage.ts";

/** How a task row is on its way out: ticked off, or just gone (skipped, postponed, deleted). */
export type Leaving = "done" | "gone";

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  /** Tells one toast from the next, also when they say the same. */
  id: number;
  text: string;
  /** A second, quieter line. */
  detail?: string;
  tone: "plain" | "error";
  action?: ToastAction;
}

export type Notify = (
  text: string,
  options?: { detail?: string; tone?: Toast["tone"]; action?: ToastAction },
) => void;

/** How an action ended. A failure has already been shown, unless it names `fields`. */
export type Outcome<T = unknown> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string; fields: FieldErrors };

export interface Snapshot {
  /** Null until the first answer is in. */
  state: State | null;
  /** Why the first read failed: the app can't start without it. */
  loadError: string | null;
  /** The last background read failed, so what is shown may be out of date. */
  offline: boolean;
  /** The member this device picked. It may no longer exist: see `activeMember`. */
  activeId: number | null;
  toast: Toast | null;
  /** Tasks whose row is playing its way out while the request runs. */
  leaving: ReadonlyMap<number, Leaving>;
}

export interface Actions {
  /** Reads the state again. Quiet: a failure only sets `offline`. */
  refresh(): Promise<void>;
  /** Creates the two members; the device that did it becomes the first of them. */
  setup(names: [string, string]): Promise<Outcome<State>>;
  updateMember(id: number, input: MemberInput): Promise<Outcome<State>>;
  testNotification(memberId: number): Promise<Outcome<{ ok: true }>>;
  saveSettings(settings: Settings): Promise<Outcome<State>>;
  /** The outcome's value is the room that was created. */
  createRoom(name: string): Promise<Outcome<Room>>;
  renameRoom(id: number, name: string): Promise<Outcome<State>>;
  deleteRoom(id: number): Promise<Outcome<State>>;
  /** Tried again after an answer that got lost, it doesn't create the task twice. */
  createTask(input: TaskInput): Promise<Outcome<State>>;
  updateTask(id: number, input: TaskUpdate): Promise<Outcome<State>>;
  /** Shows a toast with "Rückgängig". */
  deleteTask(task: Task): Promise<Outcome<State>>;
  restoreTask(task: Pick<Task, "id" | "title">): Promise<Outcome<State>>;
  /** Done by the active member, today or on `doneOn`. Shows a toast with "Rückgängig". */
  completeTask(task: Task, doneOn?: IsoDate): Promise<Outcome<Completion>>;
  /** Recurring tasks only. Shows a toast with "Rückgängig". */
  skipTask(task: Task): Promise<Outcome<Completion>>;
  /** Shows a toast with "Rückgängig", unless this gave the task its first date. */
  postponeTask(task: Task, to: IsoDate): Promise<Outcome<State>>;
  /** Takes a history entry back; `title` is only for the toast. */
  undoCompletion(completionId: number, title?: string): Promise<Outcome<State>>;
  /** Says in a toast why a task the member was looking at is no longer open. */
  explainGone(task: Pick<Task, "id" | "title">): Promise<void>;
}

export interface Store {
  get(): Snapshot;
  subscribe(listener: () => void): () => void;
  /** Remembers on this device who is holding it. */
  chooseMember(id: number): void;
  notify: Notify;
  /** Takes the toast away; with an id only if it is still that one. */
  dismissToast(id?: number): void;
  actions: Actions;
}

/** How long a row gets to leave before the list is rearranged (styles/tasks.css). */
export const LEAVE_MS = 560;

export interface StoreOptions {
  api?: typeof serverApi;
  /** Waits for a row's way out; tests don't. */
  wait?: (ms: number) => Promise<void>;
}

/** Nobody knows whether the server did it: the answer was lost, or a proxy gave another one. */
const isUnanswered = (status: number) => status === 0 || status >= 500;

/** Which occurrence the page was showing, so the server can tell that the other phone was faster. */
function shown(task: Task): Pick<Task, "dueOn" | "lastEntryId"> {
  return { dueOn: task.dueOn, lastEntryId: task.lastEntryId };
}

/** A task's own fields as text, to tell whether two are the same. */
function inputText(task: TaskInput): string {
  const { title, note, roomId, kind, interval, schedule, dueOn, visibility, assigneeId, remind } = task;
  const every = interval && [interval.count, interval.unit];
  return JSON.stringify([title, note, roomId, kind, every, schedule, dueOn, visibility, assigneeId, remind]);
}

/** The member this device acts as, or null when none was picked or the pick is no longer valid. */
export function activeMember(snapshot: Pick<Snapshot, "state" | "activeId">): Member | null {
  return snapshot.state?.members.find((member) => member.id === snapshot.activeId) ?? null;
}

export function createStore(options: StoreOptions = {}): Store {
  const api = options.api ?? serverApi;
  const wait = options.wait ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const gate = createGate();
  const listeners = new Set<() => void>();
  let toastId = 0;

  let snapshot: Snapshot = {
    state: null,
    loadError: null,
    offline: false,
    activeId: recall("member", isId),
    toast: null,
    leaving: new Map(),
  };

  function set(patch: Partial<Snapshot>): void {
    const keys = Object.keys(patch) as (keyof Snapshot)[];
    if (keys.every((key) => snapshot[key] === patch[key])) return;
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  }

  /** Shows what the server says. An answer that changes nothing keeps the object, and with it the screen. */
  function adopt(next: State): void {
    const same = snapshot.state !== null && JSON.stringify(snapshot.state) === JSON.stringify(next);
    set({ state: same ? snapshot.state : next, loadError: null, offline: false });
  }

  function setLeaving(taskId: number, how: Leaving | null): void {
    const leaving = new Map(snapshot.leaving);
    if (how === null) leaving.delete(taskId);
    else leaving.set(taskId, how);
    set({ leaving });
  }

  const notify: Notify = (text, options = {}) => {
    set({ toast: { id: ++toastId, text, tone: "plain", ...options } });
  };

  async function refresh(): Promise<void> {
    const accept = gate.reading();
    try {
      const next = await api.state();
      if (accept()) adopt(next);
      else set({ offline: false });
    } catch (err) {
      if (snapshot.state === null) set({ loadError: message(err) });
      // A read that something newer overtook says nothing about the connection now.
      else if (accept()) set({ offline: true });
    }
  }

  /**
   * One write: sends it, adopts the state of the answer, announces a failure.
   * `leave` lets the task's row play its way out before the list changes.
   */
  async function send<T>(
    call: () => Promise<T>,
    stateOf: ((answer: T) => State) | null,
    leave?: { taskId: number; how: Leaving },
  ): Promise<Outcome<T>> {
    const done = gate.writing();
    let reread = false;
    try {
      const played = leave ? wait(LEAVE_MS) : null;
      if (leave) setLeaving(leave.taskId, leave.how);
      const answer = await call();
      await played;
      if (stateOf) adopt(stateOf(answer));
      return { ok: true, value: answer };
    } catch (err) {
      const failure = err instanceof ApiFailure ? err : new ApiFailure(0, message(err));
      if (failure.state) adopt(failure.state);
      // The page showed something that is no longer so (a task that is gone,
      // a room that was deleted), and nobody said what is.
      // Or the answer was lost, and the server may have done it all the same.
      else if ([404, 409, 422].includes(failure.status) || isUnanswered(failure.status)) reread = true;
      // What is done to a row has no form that could show the fields.
      const named = Object.keys(failure.fields).length > 0 && !leave;
      if (!named) notify(failure.message, { tone: "error" });
      return { ok: false, status: failure.status, error: failure.message, fields: failure.fields };
    } finally {
      if (leave) setLeaving(leave.taskId, null);
      done();
      if (gate.overlapped() || reread) void refresh();
    }
  }

  /** The active member's id for an action done in their name, or a failure when nobody was picked. */
  function actor(): number | null {
    const member = activeMember(snapshot);
    if (!member) notify("Wähle zuerst, wer du bist.", { tone: "error" });
    return member?.id ?? null;
  }

  const NOBODY: Outcome<never> = { ok: false, status: 0, error: "Wähle zuerst, wer du bist.", fields: {} };

  /** "Wieder fällig am 10. Aug.", for a recurring task that moved on. */
  function nextDueLine(state: State, taskId: number): string | undefined {
    const next = state.tasks.find((task) => task.id === taskId);
    return next ? dueAgainNote(next.dueOn, state.today) : undefined;
  }

  /** Undoes a postponement: `task` as it is due now, `to` the date from before, passed or not. */
  async function takeBack(task: Task, to: IsoDate): Promise<void> {
    const outcome = await send(
      () => api.postponeTask(task.id, { ...shown(task), to, undo: true }),
      (state) => state,
    );
    if (outcome.ok) notify(`Zurückgenommen: ${task.title}`);
  }

  /** A new task whose answer was lost, and the tasks there were before it. */
  let lost: { input: string; before: ReadonlySet<number> } | null = null;

  /** Reads the state again, and answers it if the lost task turns out to be there. */
  async function findLost(): Promise<State | null> {
    await refresh();
    const { state } = snapshot;
    const found = state?.tasks.some(
      (task) => !lost!.before.has(task.id) && inputText(task) === lost!.input,
    );
    if (!state || !found) return null;
    lost = null;
    return state;
  }

  function chooseMember(id: number): void {
    remember("member", id);
    set({ activeId: id });
  }

  const actions: Actions = {
    refresh,

    setup: (names) =>
      send(
        () => api.setup({ names }),
        (state) => {
          // Whoever typed the names put their own first ("Dein Name"), so this
          // device is theirs. Every other device asks "Wer bist du?".
          const first = state.members.find((member) => member.position === 0);
          if (first) chooseMember(first.id);
          return state;
        },
      ),

    updateMember: (id, input) => send(() => api.updateMember(id, input), (state) => state),

    testNotification: async (memberId) => {
      const outcome = await send(() => api.testNotification(memberId), null);
      if (outcome.ok) notify("Test gesendet. Schau aufs Handy.");
      return outcome;
    },

    saveSettings: (settings) => send(() => api.saveSettings(settings), (state) => state),

    createRoom: async (name) => {
      const before = new Set(snapshot.state?.rooms.map((room) => room.id));
      const outcome = await send(() => api.createRoom({ name }), (state) => state);
      if (!outcome.ok) return outcome;
      const wanted = name.trim().toLowerCase();
      const rooms = outcome.value.rooms;
      const created =
        rooms.find((room) => !before.has(room.id) && room.name.toLowerCase() === wanted) ??
        rooms.find((room) => room.name.toLowerCase() === wanted) ??
        rooms.at(-1)!;
      return { ok: true, value: created };
    },

    renameRoom: (id, name) => send(() => api.renameRoom(id, { name }), (state) => state),

    deleteRoom: (id) => send(() => api.deleteRoom(id), (state) => state),

    createTask: async (input) => {
      const text = inputText(input);
      if (lost?.input === text) {
        const state = await findLost();
        if (state) return { ok: true, value: state };
      } else {
        lost = { input: text, before: new Set(snapshot.state?.tasks.map((task) => task.id)) };
      }
      const outcome = await send(() => api.createTask(input), (state) => state);
      if (outcome.ok || !isUnanswered(outcome.status)) {
        lost = null;
        return outcome;
      }
      const state = await findLost();
      return state ? { ok: true, value: state } : outcome;
    },

    updateTask: (id, input) => send(() => api.updateTask(id, input), (state) => state),

    deleteTask: async (task) => {
      const outcome = await send(() => api.deleteTask(task.id), (state) => state, {
        taskId: task.id,
        how: "gone",
      });
      if (outcome.ok) {
        notify(`Gelöscht: ${task.title}`, {
          action: { label: "Rückgängig", run: () => void actions.restoreTask(task) },
        });
      }
      return outcome;
    },

    restoreTask: async (task) => {
      const outcome = await send(() => api.restoreTask(task.id), (state) => state);
      if (outcome.ok) notify(`Wieder da: ${task.title}`);
      return outcome;
    },

    completeTask: async (task, doneOn) => {
      const memberId = actor();
      if (memberId === null) return NOBODY;
      const outcome = await send(
        () => api.completeTask(task.id, { memberId, ...shown(task), ...(doneOn ? { doneOn } : {}) }),
        (answer) => answer.state,
        { taskId: task.id, how: "done" },
      );
      if (!outcome.ok) return outcome;
      const { state, completion } = outcome.value;
      notify(`Erledigt: ${task.title}`, {
        detail: nextDueLine(state, task.id),
        action: {
          label: "Rückgängig",
          run: () => void actions.undoCompletion(completion.id, task.title),
        },
      });
      return { ok: true, value: completion };
    },

    skipTask: async (task) => {
      const memberId = actor();
      if (memberId === null) return NOBODY;
      const outcome = await send(
        () => api.skipTask(task.id, { memberId, ...shown(task) }),
        (answer) => answer.state,
        { taskId: task.id, how: "gone" },
      );
      if (!outcome.ok) return outcome;
      const { state, completion } = outcome.value;
      notify(`Übersprungen: ${task.title}`, {
        detail: nextDueLine(state, task.id),
        action: {
          label: "Rückgängig",
          run: () => void actions.undoCompletion(completion.id, task.title),
        },
      });
      return { ok: true, value: completion };
    },

    postponeTask: async (task, to) => {
      const outcome = await send(
        () => api.postponeTask(task.id, { ...shown(task), to }),
        (state) => state,
        { taskId: task.id, how: "gone" },
      );
      if (outcome.ok) {
        const before = task.dueOn;
        // A task without a date wasn't moved, it got its first date.
        notify(`${before === null ? "Eingeplant" : "Verschoben"}: ${task.title}`, {
          detail: `Fällig ${dueLabel(to, outcome.value.today)}`,
          action:
            before === null
              ? undefined
              : { label: "Rückgängig", run: () => void takeBack({ ...task, dueOn: to }, before) },
        });
      }
      return outcome;
    },

    undoCompletion: async (completionId, title) => {
      const outcome = await send(() => api.undoCompletion(completionId), (state) => state);
      if (outcome.ok) notify(title ? `Zurückgenommen: ${title}` : "Zurückgenommen.");
      return outcome;
    },

    explainGone: async ({ id, title }) => {
      // The state only has open tasks; what happened stands in the history.
      const entries = await api.taskHistory(id).catch(() => null);
      const last = entries?.[0];
      if (entries === null) {
        notify(`Nicht mehr offen: ${title}`, { detail: "Erledigt oder gelöscht" });
      } else if (last && !last.taskDeleted) {
        const by = snapshot.state?.members.find((member) => member.id === last.memberId);
        notify(`Schon erledigt: ${title}`, { detail: by && `von ${by.name}` });
      } else {
        // Without an entry it was never done, so it can only have been deleted.
        notify(`Gelöscht: ${title}`);
      }
    },
  };

  return {
    get: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    chooseMember,
    notify,
    dismissToast(id) {
      if (id === undefined || snapshot.toast?.id === id) set({ toast: null });
    },
    actions,
  };
}

/** How often the page looks for what the other phone has done. */
export const SYNC_MS = 15_000;

/**
 * Keeps two phones in step: reads the state now, every 15 seconds while the
 * page is visible, and whenever it comes back to the foreground. Returns what
 * stops it.
 */
export function startSync(store: Store): () => void {
  const read = () => {
    if (document.visibilityState === "visible") void store.actions.refresh();
  };
  void store.actions.refresh();
  const timer = setInterval(read, SYNC_MS);
  document.addEventListener("visibilitychange", read);
  window.addEventListener("online", read);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", read);
    window.removeEventListener("online", read);
  };
}
