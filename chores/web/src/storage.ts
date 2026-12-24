// What the browser remembers for whoever holds this phone: who they are and how
// they like their list, never facts about the tasks (those are the server's).
// Reading and writing may both fail (storage blocked or full), and then the
// app simply starts from its defaults.

const PREFIX = "chores.";

/** The stored value, or null when there is none or it doesn't pass the check. */
export function recall<T>(key: string, valid: (value: unknown) => value is T): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    return valid(value) ? value : null;
  } catch {
    return null;
  }
}

/** Stores a value; null forgets it. */
export function remember(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Nothing to do about it, and nothing depends on it.
  }
}

export const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
export const isId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
