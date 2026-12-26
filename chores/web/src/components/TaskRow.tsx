// A task as a list shows it: a large tick to complete it, the title, when it
// is due, the interval, the room and who it is assigned to. Tapping the row
// (anywhere but the buttons) opens the task.
import { Fragment } from "react";
import type { IsoDate, Task } from "../../../shared/api.ts";
import { dueStatus } from "../../../shared/schedule.ts";
import { useApp } from "../AppContext.tsx";
import { agoLabel, dueLabel, intervalLabel } from "../format.ts";
import type { Leaving } from "../store.ts";
import { Avatar } from "./Avatar.tsx";
import { Icon } from "./icons.tsx";

const NBSP = "\u00a0";

/** Who a task is for, as the avatar of a row is read out. */
export function assigneeLabel(task: Task, me: { id: number }, name: string | null): string {
  if (task.visibility === "personal") return task.assigneeId === me.id ? "Nur für mich" : `Nur für ${name}`;
  return name === null ? "Egal wer" : `Zugewiesen an ${name}`;
}

/** A one-off task on the list was never done, so there is nothing to say. */
function lastDoneLabel(task: Task, today: IsoDate): string | null {
  if (task.lastDone) return `zuletzt ${agoLabel(task.lastDone.doneOn, today, "short")}`;
  return task.kind === "recurring" ? "noch nie erledigt" : null;
}

export function TaskRow(props: {
  task: Task;
  onOpen: (task: Task) => void;
  onComplete: (task: Task) => void;
  /** Adds the button "Morgen", for a task that is due and won't be done today. */
  onTomorrow?: (task: Task) => void;
  /** Plays the row's way out: `app.leaving.get(task.id)`. */
  leaving?: Leaving;
  /** For a list that is grouped by room already. */
  hideRoom?: boolean;
  /** Adds "zuletzt vor 3 Tagen" to the row, or "noch nie erledigt" to a recurring task. */
  showLastDone?: boolean;
}) {
  const { task, leaving, hideRoom = false, showLastDone = false } = props;
  const app = useApp();
  const status = dueStatus(task.dueOn, app.today);
  const assignee = app.member(task.assigneeId);
  const room = hideRoom ? null : app.room(task.roomId);

  const facts = [
    dueLabel(task.dueOn, app.today),
    task.interval ? intervalLabel(task.interval) : null,
    room?.name ?? null,
    showLastDone ? lastDoneLabel(task, app.today) : null,
  ]
    .filter((fact) => fact !== null);

  return (
    <li
      className={`task-row is-${status} ${leaving ? `is-leaving is-leaving-${leaving}` : ""}`}
      // Whatever happens to a row that is leaving has happened already.
      inert={leaving !== undefined}
    >
      <div className="task-row-inner">
        <button
          type="button"
          className="tick"
          aria-label={`„${task.title}“ erledigen`}
          onClick={() => props.onComplete(task)}
        >
          <span className="tick-ring">
            <Icon name="check" size={18} stroke={3} />
          </span>
        </button>
        <button type="button" className="task-row-main" onClick={() => props.onOpen(task)}>
          <span className="task-row-text">
            <span className="task-row-title">{task.title}</span>
            <span className="task-row-meta">
              {/* A fact stays in one piece ("alle 3 Monate") where it fits; the line breaks between facts. */}
              {facts.map((fact, index) => (
                <Fragment key={index}>
                  <span className="task-row-fact">
                    <span className={index === 0 ? "task-row-due" : undefined}>{fact}</span>
                    {index < facts.length - 1 && `${NBSP}·`}
                  </span>{" "}
                </Fragment>
              ))}
            </span>
          </span>
          <span className="task-row-who">
            <Avatar
              member={assignee}
              size="s"
              label={assigneeLabel(task, app.me, assignee?.name ?? null)}
            />
            {task.visibility === "personal" && (
              <span className="task-row-personal" aria-hidden>
                <Icon name="personal" size={10} stroke={2.6} />
              </span>
            )}
          </span>
        </button>
        {props.onTomorrow && (
          <button
            type="button"
            className="task-row-tomorrow"
            aria-label={`„${task.title}“ auf morgen verschieben`}
            onClick={() => props.onTomorrow?.(task)}
          >
            <span>Morgen</span>
          </button>
        )}
      </div>
    </li>
  );
}
