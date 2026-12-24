// Which tasks a member sees, how the lists sort them into groups, and the
// search (SPEC "Visibility", "Screens" 2 and 5). Pure functions over the state.
import type { IsoDate, Room, Task } from "../../shared/api.ts";
import { dueStatus, type DueStatus } from "../../shared/schedule.ts";

/** The start screen's filter: everything the member sees, or what is theirs to do. */
export type Filter = "all" | "mine";

/** Who is looking, and how they set up their list on this device. */
export interface Viewer {
  /** The active member of the device. */
  activeId: number;
  filter: Filter;
  /** The checkbox "Auch … Aufgaben zeigen": the other member's personal tasks. */
  showOther: boolean;
}

/** Theirs to do: assigned to the member, or to either ("Egal wer"). */
export function isAssignedTo(task: Task, memberId: number): boolean {
  return task.assigneeId === null || task.assigneeId === memberId;
}

/** A personal task of the other member, hidden unless the checkbox is set. */
export function isOthersPersonal(task: Task, activeId: number): boolean {
  return task.visibility === "personal" && task.assigneeId !== null && task.assigneeId !== activeId;
}

/**
 * Whether the viewer's list shows the task: all shared tasks and their own
 * personal ones, the other member's personal ones only with the checkbox, and
 * under "Meine" only what is assigned to them or to either.
 */
export function isShown(task: Task, viewer: Viewer): boolean {
  if (isOthersPersonal(task, viewer.activeId) && !viewer.showOther) return false;
  return viewer.filter === "all" || isAssignedTo(task, viewer.activeId);
}

export function shownTasks(tasks: readonly Task[], viewer: Viewer): Task[] {
  return tasks.filter((task) => isShown(task, viewer));
}

/** How many tasks the checkbox would bring into view. */
export function othersPersonalCount(tasks: readonly Task[], activeId: number): number {
  return tasks.filter((task) => isOthersPersonal(task, activeId)).length;
}

/** The start screen's groups, top to bottom. */
export const GROUP_ORDER: readonly DueStatus[] = ["overdue", "today", "soon", "later", "someday"];

export const GROUP_TITLES: Record<DueStatus, string> = {
  overdue: "Überfällig",
  today: "Heute",
  soon: "Diese Woche",
  later: "Später",
  someday: "Irgendwann",
};

export interface DueGroup {
  status: DueStatus;
  /** The most urgent first; tasks of the same day by title. */
  tasks: Task[];
}

const byTitle = new Intl.Collator("de").compare;

/** The most urgent first, tasks without a date last, the same day by title. */
export function byUrgency(a: Task, b: Task): number {
  if (a.dueOn === b.dueOn) return byTitle(a.title, b.title) || a.id - b.id;
  if (a.dueOn === null) return 1;
  if (b.dueOn === null) return -1;
  return a.dueOn < b.dueOn ? -1 : 1;
}

/** Sorts tasks into Überfällig, Heute, Diese Woche, Später and Irgendwann; empty groups are left out. */
export function groupByDue(tasks: readonly Task[], today: IsoDate): DueGroup[] {
  const sorted = [...tasks].sort(byUrgency);
  return GROUP_ORDER.map((status) => ({
    status,
    tasks: sorted.filter((task) => dueStatus(task.dueOn, today) === status),
  })).filter((group) => group.tasks.length > 0);
}

export interface RoomGroup {
  /** Null for the tasks without a room. */
  room: Room | null;
  tasks: Task[];
}

/**
 * Sorts tasks by room, in the order the household keeps its rooms; tasks
 * without one come last. The most urgent first within a room; empty rooms are
 * left out.
 */
export function groupByRoom(tasks: readonly Task[], rooms: readonly Room[]): RoomGroup[] {
  const sorted = [...tasks].sort(byUrgency);
  const known = new Set<number | null>(rooms.map((room) => room.id));
  return [
    ...rooms.map((room) => ({ room, tasks: sorted.filter((task) => task.roomId === room.id) })),
    { room: null, tasks: sorted.filter((task) => !known.has(task.roomId)) },
  ].filter((group) => group.tasks.length > 0);
}

/** Without case and accents, so "kuche" finds "Küche". */
function plain(text: string): string {
  return text.toLocaleLowerCase("de").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ß", "ss");
}

/** The tasks that have every word of the query somewhere in their title, note or room. */
export function searchTasks(tasks: readonly Task[], rooms: readonly Room[], query: string): Task[] {
  const words = plain(query).split(/\s+/).filter((word) => word !== "");
  return tasks.filter((task) => {
    const room = rooms.find((r) => r.id === task.roomId);
    const text = plain(`${task.title}\n${task.note}\n${room?.name ?? ""}`);
    return words.every((word) => text.includes(word));
  });
}
