// The bottom sheet, a centred dialog on a wide screen: one frame for every
// menu, picker and question, so all of them close the same way (a tap beside
// it, the ✕, Escape, the back button) and all of them keep the keyboard inside.
//
// It renders into <body>, above the shell, so it can be opened from anywhere:
// a page just renders `<Sheet>` while its own state says it is open.
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLayer } from "../layers.ts";
import { Icon } from "./icons.tsx";

const FOCUSABLE =
  "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

const stopsIn = (box: Element) => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];

/**
 * Keeps Tab inside `box`. A toast's button ("Rückgängig") lies outside every
 * layer, so it takes a place in the round between the last stop and the first.
 */
export function keepFocusInside(event: KeyboardEvent, box: HTMLElement | null): void {
  if (event.key !== "Tab" || !box) return;
  const stops = stopsIn(box);
  const toast = document.querySelector<HTMLElement>(".toast-action");
  const [first, last] = [stops[0], stops.at(-1)];
  const at = document.activeElement;
  if (event.shiftKey && (at === first || at === box)) {
    event.preventDefault();
    (toast ?? last)?.focus();
  } else if (!event.shiftKey && at === last) {
    event.preventDefault();
    (toast ?? first)?.focus();
  }
}

/** The way from a toast's button back into the topmost layer. */
export function leaveToast(event: KeyboardEvent): void {
  const layer = document.querySelector(".layer:not([inert])");
  if (event.key !== "Tab" || !layer) return;
  event.preventDefault();
  const stops = stopsIn(layer);
  (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
}

/** What had the focus when a layer opened, by the layer's element. */
const openers = new WeakMap<Element, HTMLElement | null>();

/**
 * Where the focus goes back to. A layer that was opened from one that closed
 * with it (the menu's "Einstellungen", a step inside a sheet) goes back to
 * where that one was opened from.
 */
function connectedOpener(opener: HTMLElement | null): HTMLElement | null {
  let target = opener;
  while (target && !target.isConnected) {
    const layer = target.closest("[role='dialog']");
    target = (layer && openers.get(layer)) ?? null;
  }
  return target;
}

/**
 * Moves the focus into a layer when it opens and back to where it was when it
 * closes. A field that asked for it (autoFocus) keeps it.
 */
export function useFocusInside(box: { current: HTMLElement | null }): void {
  // Read while rendering: by the time an effect runs, autoFocus has moved it.
  const opener = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => {
    const before = opener.current;
    if (box.current) openers.set(box.current, before);
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => {
      // What lies underneath is `inert` until this commit is through.
      setTimeout(() => connectedOpener(before)?.focus({ preventScroll: true }), 0);
    };
  }, [box]);
}

/**
 * Tells a click beside a dialog, for the element that fills the screen around
 * it. The click has to start and end there: marking a text and letting go
 * outside is no wish to leave, and neither is pressing outside and thinking
 * better of it over the dialog.
 */
export function useClickBeside(leave: () => void) {
  const beside = useRef(false);
  const own = (event: MouseEvent | PointerEvent) => event.target === event.currentTarget;
  return {
    onPointerDown: (event: PointerEvent) => {
      beside.current = own(event);
    },
    onPointerUp: (event: PointerEvent) => {
      beside.current &&= own(event);
    },
    onClick: (event: MouseEvent) => {
      if (beside.current && own(event)) leave();
    },
  };
}

export function Sheet(props: {
  /** Names the dialog and stands on top of it. */
  title: string;
  /** A quieter line under the title. */
  subtitle?: ReactNode;
  /** The ✕ and a tap beside the sheet; also Escape and the back button, unless `onBack` is given. */
  onClose: () => void;
  /**
   * For a step inside a sheet: shows an arrow in front of the title, and
   * Escape and the back button go one step back instead of closing.
   */
  onBack?: () => void;
  children: ReactNode;
  /** For styles of one particular sheet. */
  className?: string;
}) {
  const { title, subtitle, onClose, onBack, children, className = "" } = props;
  const box = useRef<HTMLDivElement>(null);
  const top = useLayer(onBack ?? onClose);
  useFocusInside(box);
  const beside = useClickBeside(onClose);

  return createPortal(
    <div className="layer sheet-back" inert={!top} {...beside}>
      <div
        className={`sheet ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={box}
        onKeyDown={(event) => keepFocusInside(event, box.current)}
      >
        <header className="sheet-head">
          {onBack && (
            <button type="button" className="icon-button sheet-back-button" aria-label="Zurück" onClick={onBack}>
              <Icon name="back" size={24} />
            </button>
          )}
          <div className="sheet-heading">
            <h2 className="sheet-title">{title}</h2>
            {subtitle && <p className="sheet-subtitle">{subtitle}</p>}
          </div>
          <button type="button" className="icon-button sheet-close" aria-label="Schließen" onClick={onClose}>
            <Icon name="close" size={22} />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}
