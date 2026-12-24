// What every page inside the shell can reach with `useApp()`: the state, who
// is holding the phone, the actions, and the ways to open what lies on top of
// a page (a task's sheet, the editor, the settings).
import { createContext, useContext } from "react";
import type { IsoDate, Member, Room, State, Task, TaskInput } from "../../shared/api.ts";
import type { Actions, Leaving, Notify } from "./store.ts";

/** What the editor opens with: a task to change, or a new one, empty or prefilled. */
export type EditorStart = { task: Task } | { start?: Partial<TaskInput> };

export interface App {
  /** The server's last answer. The object only changes when its content does. */
  state: State;
  /** Today in the household's time zone (`state.today`); never ask the browser's clock. */
  today: IsoDate;
  /** The active member: whoever picked themselves on this device. */
  me: Member;
  /** The other member of the household. */
  other: Member;
  /** Looks a member up; null for "Egal wer" and for one who no longer exists. */
  member(id: number | null): Member | null;
  /** Looks a room up; null for no room. */
  room(id: number | null): Room | null;
  /** Tasks whose row is on its way out while a request runs; hand it to `TaskRow`. */
  leaving: ReadonlyMap<number, Leaving>;
  /** Everything that changes something. See `Actions` in store.ts for the rules. */
  actions: Actions;
  /** Shows a toast. */
  notify: Notify;
  /** Makes this device act as the given member. */
  chooseMember(id: number): void;
  /** Opens the task's sheet over the current page. */
  openTask(taskId: number): void;
  /** Opens the editor: `{ task }` to change one, `{ start }` or nothing for a new one. */
  openEditor(start?: EditorStart): void;
  openSettings(): void;
}

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp() is only available inside the shell");
  return app;
}
