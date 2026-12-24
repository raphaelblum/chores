// Everything that lies on top of the page (sheets, the editor, the settings)
// is a layer. This file keeps the stack of them, for two things:
//
// - One way out: Escape on a keyboard, the back button on a phone. Without the
//   latter Android leaves the app, and with it Home Assistant's page, when all
//   the user wanted was to close a sheet.
// - What lies underneath is out of reach: the shell is `inert` while any layer
//   is open, and so is every layer but the topmost.
//
// While anything is open there is exactly one extra entry in the browser's
// history. Going back uses it up and closes the topmost layer; if more layers
// are left, a new one is put in. Closing with a button takes the entry out
// again, so the history never piles up.
import { useEffect, useRef, useSyncExternalStore } from "react";

interface Layer {
  close: () => void;
}

const layers: Layer[] = [];
const listeners = new Set<() => void>();

let armed = false;
/** Our own `history.back()` is on its way and must not close anything. */
let retreating = false;
let scheduled = false;

/** Brings the history in line with the layers, once the current render settled. */
function settle(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    if (retreating) return;
    if (layers.length > 0 && !armed) {
      history.pushState({ layer: true }, "");
      armed = true;
    } else if (layers.length === 0 && armed) {
      armed = false;
      // Somebody else (Home Assistant around us) may have put an entry on top
      // of ours. Then ours stays: going back would undo theirs.
      if (!(history.state as { layer?: boolean } | null)?.layer) return;
      retreating = true;
      history.back();
      // Should the answer never come, the next step back is the user's again.
      setTimeout(() => {
        if (!retreating) return;
        retreating = false;
        settle();
      }, 500);
    }
  }, 0);
}

function changed(): void {
  for (const listener of listeners) listener();
  settle();
}

function onBack(): void {
  armed = false;
  if (retreating) retreating = false;
  else layers.at(-1)?.close();
  settle();
}

function onKey(event: KeyboardEvent): void {
  // A field that has its own use for Escape says so by preventing the default.
  if (event.key !== "Escape" || event.defaultPrevented) return;
  const top = layers.at(-1);
  if (!top) return;
  event.preventDefault();
  top.close();
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", onBack);
  window.addEventListener("keydown", onKey);
  // A reload with a layer open keeps our entry but not the layer; without this
  // the next step back would do nothing.
  if ((history.state as { layer?: boolean } | null)?.layer) {
    armed = true;
    settle();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Makes the calling component a layer while it is mounted: `close` runs on
 * Escape and on the back button. Returns whether it is the topmost layer; one
 * that isn't should be `inert`.
 */
export function useLayer(close: () => void): boolean {
  const latest = useRef(close);
  latest.current = close;
  const own = useRef<Layer | null>(null);
  own.current ??= { close: () => latest.current() };

  useEffect(() => {
    const layer = own.current!;
    layers.push(layer);
    changed();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      changed();
    };
  }, []);

  // Before its effect has run a new layer is not in the stack yet; it is on
  // its way to the top.
  return useSyncExternalStore(
    subscribe,
    () => !layers.includes(own.current!) || layers.at(-1) === own.current,
  );
}

/** Whether anything lies on top of the page. */
export function useLayersOpen(): boolean {
  return useSyncExternalStore(subscribe, () => layers.length > 0);
}
