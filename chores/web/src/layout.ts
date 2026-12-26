// How much room the window gives the app. The phone's layout is the base: one
// column, the tab bar at the lower edge. A wider window (a tablet, a desktop
// browser) gets a bar at the top instead, and from a certain width a page
// stands in two columns.
//
// The shell asks here and hands the answer on to the stylesheets as classes
// (`is-wide`, `has-columns`), so a page is laid out by the window alone, never
// by what happens to be on it: a title that moved aside because a search found
// less would be a title that jumps.
import { useSyncExternalStore } from "react";

/** From here on the navigation is a bar at the top. Also in styles/sheet.css, for the dialogs. */
const WIDE = "(min-width: 720px)";
/** From here on two columns of tasks fit next to each other. */
const TWO_COLUMNS = "(min-width: 900px)";

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(query).matches,
  );
}

/** Whether the window is wider than a phone held upright. */
export const useWide = (): boolean => useMedia(WIDE);

/** How many columns of tasks a page has room for. */
export const useColumns = (): 1 | 2 => (useMedia(TWO_COLUMNS) ? 2 : 1);

/** Something that takes a place in a column, and how tall it is next to the others. */
export interface Placed<Key> {
  key: Key;
  height: number;
}

/** Which column each item stands in, and what the split was made for. */
export interface Placement<Key> {
  /** Whatever a new split is due for when it changes: the number of columns, a search. */
  basis: string;
  columnOf: ReadonlyMap<Key, number>;
}

/**
 * Splits items over two columns that read like a newspaper's: the first ones
 * on the left, the rest on the right, divided where the two columns come out
 * most alike in height. One column takes everything.
 */
export function splitIntoColumns<Key>(items: readonly Placed<Key>[], columns: number): Map<Key, number> {
  const total = items.reduce((sum, item) => sum + item.height, 0);
  let left = 0;
  let before = 0;
  let best = Infinity;
  // `left` items on the left: the split with the smallest difference, and of
  // two alike the one that leaves more on the left.
  for (let count = 0; count <= items.length; count++) {
    const difference = Math.abs(total - 2 * before);
    if (difference <= best) {
      best = difference;
      left = count;
    }
    before += items[count]?.height ?? 0;
  }
  return new Map(items.map((item, index) => [item.key, columns < 2 || index < left ? 0 : 1]));
}

/**
 * The placement to go on with. Items that are still there keep their column,
 * so nothing jumps to the other side because a neighbour left or a row was
 * ticked; a new split is made when an item turns up that has no place yet, or
 * when the basis changed.
 */
export function settleColumns<Key>(
  before: Placement<Key> | null,
  items: readonly Placed<Key>[],
  columns: number,
  basis: string,
): Placement<Key> {
  const settled = before?.basis === basis && items.every((item) => before.columnOf.has(item.key));
  return settled ? before : { basis, columnOf: splitIntoColumns(items, columns) };
}
