// The household's history as the page holds it: the pages read so far, from
// the newest entry down, and how a new read is fitted into them. Pure
// functions; the requests are handed in.
import type { Completion, HistoryPage, IsoDate } from "../../shared/api.ts";

export type ReadPage = (page: { before?: number | null; limit?: number }) => Promise<HistoryPage>;

/** The most entries the server gives in one answer (server/history.ts). */
const MAX_LIMIT = 200;

/**
 * Reads the history from the top. The first time that is one page; with
 * something loaded already it is everything down to where that ended, so that
 * nothing the member was looking at goes missing.
 */
export async function readHistory(read: ReadPage, loaded: HistoryPage | null): Promise<HistoryPage> {
  if (loaded === null) return read({});
  // `next` is the id of the last entry shown; without one the end was reached.
  const floor = loaded.next ?? 0;
  const found: Completion[] = [];
  let before: number | null = null;
  do {
    const page: HistoryPage = await read({ before, limit: MAX_LIMIT });
    found.push(...page.entries);
    before = page.next;
  } while (before !== null && before > floor);

  const entries = found.filter((entry) => entry.id >= floor);
  const more = before !== null || entries.length < found.length;
  return { entries, next: more ? floor : null };
}

/** Puts an older page under what is loaded. */
export function withOlder(loaded: HistoryPage, older: HistoryPage): HistoryPage {
  const last = loaded.entries.at(-1)?.id ?? Infinity;
  return {
    entries: [...loaded.entries, ...older.entries.filter((entry) => entry.id < last)],
    next: older.next,
  };
}

/**
 * Replaces what is loaded by a fresh read of it. `floor` is the `next` the
 * read started from: an older page that arrived meanwhile lies below and stays.
 */
export function withFresh(loaded: HistoryPage, fresh: HistoryPage, floor: number | null): HistoryPage {
  const below = floor === null ? [] : loaded.entries.filter((entry) => entry.id < floor);
  if (below.length === 0) return fresh;
  return { entries: [...fresh.entries, ...below], next: loaded.next };
}

export interface HistoryDay {
  day: IsoDate;
  entries: Completion[];
}

/**
 * The entries by the day they were done, the latest day first, and within a
 * day the latest entry first. What was recorded today as done yesterday
 * stands under yesterday.
 */
export function groupByDay(entries: readonly Completion[]): HistoryDay[] {
  const days = new Map<IsoDate, Completion[]>();
  for (const entry of [...entries].sort((a, b) => b.id - a.id)) {
    const same = days.get(entry.doneOn);
    if (same) same.push(entry);
    else days.set(entry.doneOn, [entry]);
  }
  return [...days]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, list]) => ({ day, entries: list }));
}
