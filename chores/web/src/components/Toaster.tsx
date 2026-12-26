// The short message over the page, whatever the page is: what just happened,
// with "Rückgängig" where it can be taken back, or what went wrong. One at a
// time; the next one replaces it.
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLayersOpen } from "../layers.ts";
import type { Toast } from "../store.ts";
import { leaveToast } from "./Sheet.tsx";

/** How long a toast stays: longer when it offers something to tap or reports a failure. */
const PLAIN_MS = 3500;
const ERROR_MS = 6000;
const ACTION_MS = 7000;

function lifetime(toast: Toast): number {
  return toast.action ? ACTION_MS : toast.tone === "error" ? ERROR_MS : PLAIN_MS;
}

export function Toaster(props: { toast: Toast | null; onDismiss: (id: number) => void }) {
  const { toast, onDismiss } = props;
  // Over a sheet the lower edge is where its buttons are.
  const raised = useLayersOpen();

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => onDismiss(toast.id), lifetime(toast));
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  // With a keyboard, "Rückgängig" is the key combination it always is: after
  // a tick the focus is nowhere near the toast. A field keeps the combination
  // for what was typed in it.
  useEffect(() => {
    const action = toast?.action;
    if (!toast || !action) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      const at = event.target as HTMLElement | null;
      if (at?.closest("input, textarea, select, [contenteditable]")) return;
      event.preventDefault();
      onDismiss(toast.id);
      action.run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toast, onDismiss]);

  // Whoever opens a sheet has moved on: a toast from before would only lie
  // on the sheet's title. One that appears while the sheet is open stays.
  const wasRaised = useRef(raised);
  useEffect(() => {
    if (raised && !wasRaised.current && toast) onDismiss(toast.id);
    wasRaised.current = raised;
    // Only the moment a layer opens counts, so the toast is no dependency.
  }, [raised]);

  // The toast says how tall it is, so what it would lie on can step aside by
  // exactly that much: at the lower edge the "+" (styles/shell.css), at the
  // upper edge the head of a tall sheet (styles/sheet.css).
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!toast || !box.current) return;
    const name = raised ? "--toast-above" : "--toast-below";
    root.style.setProperty(name, `${box.current.offsetHeight}px`);
    return () => {
      root.style.removeProperty(name);
    };
  }, [toast, raised]);

  return createPortal(
    // The region is always there, so a screen reader announces what appears in it.
    <div className={`toaster ${raised ? "is-raised" : ""}`} role="status" aria-live="polite">
      {toast && (
        <div key={toast.id} ref={box} className={`toast ${toast.tone === "error" ? "toast-error" : ""}`}>
          <div className="toast-text">
            <b>{toast.text}</b>
            {toast.detail && <span>{toast.detail}</span>}
          </div>
          {toast.action && (
            <button
              type="button"
              className="toast-action"
              onKeyDown={leaveToast}
              onClick={() => {
                onDismiss(toast.id);
                toast.action!.run();
              }}
            >
              {toast.action.label}
            </button>
          )}
          {toast.action && (
            <i
              className="toast-timer"
              style={{ animationDuration: `${lifetime(toast)}ms` }}
              aria-hidden
            />
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
