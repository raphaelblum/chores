// A question before something is lost. The Home Assistant app's webview may
// swallow `window.confirm`, so every confirmation is one of these.
import type { ReactNode } from "react";
import { Sheet } from "./Sheet.tsx";

export function ConfirmSheet(props: {
  /** The question: "Aufgabe löschen?" */
  title: string;
  /** What happens, in a sentence. */
  children?: ReactNode;
  /** The word on the button that goes ahead: "Löschen". */
  confirm: string;
  /** The word on the button that doesn't; "Abbrechen" unless said otherwise. */
  cancel?: string;
  /** Going ahead destroys something. */
  danger?: boolean;
  /** The request is on its way. */
  busy?: boolean;
  onConfirm: () => void;
  /** Also runs on Escape, the back button and a tap beside the sheet. */
  onCancel: () => void;
}) {
  const { title, children, confirm, cancel = "Abbrechen", danger = false, busy = false } = props;
  return (
    <Sheet title={title} onClose={props.onCancel} className="confirm">
      {children && <div className="confirm-text">{children}</div>}
      <div className="confirm-actions">
        <button
          type="button"
          className={`button ${danger ? "button-danger" : "button-primary"}`}
          onClick={props.onConfirm}
          disabled={busy}
        >
          {confirm}
        </button>
        <button type="button" className="button button-quiet" onClick={props.onCancel} disabled={busy}>
          {cancel}
        </button>
      </div>
    </Sheet>
  );
}
