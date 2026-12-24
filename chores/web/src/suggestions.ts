// What an empty household is offered to start from: typical maintenance that
// is easy to forget. This is content, so it is German. A room is named as the
// seed list names it and is left out when the household has no such room.
import type { Interval, Room, Task, TaskInput } from "../../shared/api.ts";

export interface Suggestion {
  title: string;
  interval: Interval;
  /** The name of the room it usually belongs to; null for the whole home. */
  room: string | null;
}

export const SUGGESTIONS: readonly Suggestion[] = [
  { title: "Hebeanlage putzen", interval: { count: 1, unit: "year" }, room: "Keller" },
  { title: "Waschmaschine entfusseln", interval: { count: 3, unit: "month" }, room: "Keller" },
  { title: "Geschirrspüler reinigen", interval: { count: 1, unit: "month" }, room: "Küche" },
  { title: "Rauchmelder testen", interval: { count: 1, unit: "year" }, room: null },
  { title: "Fettfilter im Dunstabzug reinigen", interval: { count: 3, unit: "month" }, room: "Küche" },
  { title: "Kaffeemaschine entkalken", interval: { count: 3, unit: "month" }, room: "Küche" },
  { title: "Backofen reinigen", interval: { count: 6, unit: "month" }, room: "Küche" },
  { title: "Bettwäsche wechseln", interval: { count: 2, unit: "week" }, room: "Schlafzimmer" },
  { title: "Abflüsse reinigen", interval: { count: 3, unit: "month" }, room: "Bad" },
  { title: "Fenster putzen", interval: { count: 6, unit: "month" }, room: null },
  { title: "Heizkörper entlüften", interval: { count: 1, unit: "year" }, room: null },
  { title: "Dachrinne reinigen", interval: { count: 1, unit: "year" }, room: "Garten" },
];

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The suggestions the household doesn't have a task for yet. */
export function openSuggestions(tasks: readonly Pick<Task, "title">[]): Suggestion[] {
  return SUGGESTIONS.filter((suggestion) => !tasks.some((task) => same(task.title, suggestion.title)));
}

/**
 * What the editor starts from when a suggestion is tapped: maintenance counts
 * from when it was last done, concerns both and is due from today on.
 */
export function suggestionStart(
  suggestion: Suggestion,
  rooms: readonly Room[],
): Pick<TaskInput, "title" | "kind" | "interval" | "schedule" | "roomId"> {
  const room = suggestion.room === null ? undefined : rooms.find((r) => same(r.name, suggestion.room!));
  return {
    title: suggestion.title,
    kind: "recurring",
    interval: suggestion.interval,
    schedule: "after_completion",
    roomId: room?.id ?? null,
  };
}
