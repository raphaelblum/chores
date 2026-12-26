// The "+" that adds a task: a round button that stays at the lower right of
// the page while the list scrolls under it, in reach of the thumb. Render it
// as the last child of a `.page`.
//
// A wide window has "Neue Aufgabe" in its bar instead and hides this one
// (styles/shell.css). Only with a `label` it stays, as a button in the page.
import { Icon } from "./icons.tsx";

export function AddButton(props: {
  onClick: () => void;
  /** Spelled out next to the plus, where the screen has room and the button needs words. */
  label?: string;
}) {
  return (
    <button
      type="button"
      className={`add-button ${props.label ? "add-button-wide" : ""}`}
      aria-label={props.label ? undefined : "Neue Aufgabe"}
      onClick={props.onClick}
    >
      <Icon name="plus" size={26} stroke={2.4} />
      {props.label && <span>{props.label}</span>}
    </button>
  );
}
