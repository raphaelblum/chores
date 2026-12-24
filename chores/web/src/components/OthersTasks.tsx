// The checkbox "Auch Bens Aufgaben zeigen" (SPEC "Visibility"): the other
// member's personal tasks are hidden until it is set. Every list of tasks
// follows the same choice.
import { useState } from "react";
import { useApp } from "../AppContext.tsx";
import { possessive } from "../format.ts";
import { isBoolean, recall, remember } from "../storage.ts";
import { othersPersonalCount } from "../tasks.ts";
import { CheckRow } from "./fields.tsx";

/** The choice, and how to change it. It is a habit of whoever holds this phone, so the browser keeps it. */
export function useShowOther(): [boolean, (show: boolean) => void] {
  const [showOther, setShowOther] = useState(() => recall("show-other", isBoolean) ?? false);
  return [
    showOther,
    (show) => {
      setShowOther(show);
      remember("show-other", show);
    },
  ];
}

/** Renders nothing while the other member has no personal tasks. */
export function OthersTasks(props: { checked: boolean; onChange: (show: boolean) => void }) {
  const { state, me, other } = useApp();
  const hidden = othersPersonalCount(state.tasks, me.id);
  if (hidden === 0) return null;
  return (
    <CheckRow checked={props.checked} onChange={props.onChange}>
      Auch {possessive(other.name)} Aufgaben zeigen
      <span className="count">{hidden}</span>
    </CheckRow>
  );
}
