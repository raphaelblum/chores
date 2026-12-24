// The task's sheet (SPEC "Screens" 3): its note, when it is due, how it
// repeats, who it is for, when it was last done and its history, and
// everything that can be done with it: Erledigt, Erledigt am …, Verschieben,
// Überspringen, Bearbeiten, Löschen.
import { useEffect, useRef, useState } from "react";
import type { Completion, IsoDate, Task } from "../../../shared/api.ts";
import { addDays, isIsoDate } from "../../../shared/dates.ts";
import { dueStatus } from "../../../shared/schedule.ts";
import { api } from "../api.ts";
import { useApp } from "../AppContext.tsx";
import { Avatar } from "../components/Avatar.tsx";
import { ConfirmSheet } from "../components/Confirm.tsx";
import { DateField } from "../components/fields.tsx";
import { Icon } from "../components/icons.tsx";
import { Sheet } from "../components/Sheet.tsx";
import { FIRST_DAY, LAST_DAY } from "../draft.ts";
import type { Outcome } from "../store.ts";
import {
  agoLabel,
  completionLabel,
  dayLabel,
  dueDetail,
  dueHeadline,
  fixedScheduleLabel,
  fullDayLabel,
  intervalLabel,
  postponedNote,
} from "../format.ts";

/** What tells one occurrence from another, as it is sent with every action on it. */
type Occurrence = Pick<Task, "dueOn" | "lastEntryId">;
const occurrenceOf = ({ dueOn, lastEntryId }: Task): Occurrence => ({ dueOn, lastEntryId });

type View = "main" | "done-on" | "postpone" | "delete";

export function TaskSheet(props: {
  taskId: number;
  onClose: () => void;
  onEdit: (task: Task) => void;
  /** The editor lies on top; what became of the task is then said there. */
  covered: boolean;
  /** Counts the edits this device has saved. */
  edits: number;
}) {
  const { onClose, covered, edits } = props;
  const app = useApp();
  const task = app.state.tasks.find((t) => t.id === props.taskId);
  const [view, setView] = useState<View>("main");

  // Done or deleted on the other phone while the sheet was open: an own action
  // closes the sheet before it changes anything.
  const gone = task === undefined;
  const lastShown = useRef(task);
  if (task) lastShown.current = task;
  useEffect(() => {
    if (!gone) return;
    onClose();
    if (!covered && lastShown.current) void app.actions.explainGone(lastShown.current);
    // Only the moment it goes counts.
  }, [gone]);

  // The occurrence the buttons act on: the one the sheet was opened with, or
  // that the member's own last action in it left. The sheet follows what the
  // other phone does, but a tap must not complete the next occurrence because
  // the page turned under the finger: the server refuses it and says why, and
  // from then on the sheet is about the current one. Null takes that over.
  const [meant, setMeant] = useState<Occurrence | null>(() => (task ? occurrenceOf(task) : null));
  if (task && meant === null) setMeant(occurrenceOf(task));
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);

  // An edit may have moved the date, and that is known here. It adds no
  // entry, so a completion on the other phone still counts as unseen.
  const editsBefore = useRef(edits);
  useEffect(() => {
    if (edits === editsBefore.current) return;
    editsBefore.current = edits;
    if (task) setMeant((before) => before && { ...before, dueOn: task.dueOn });
  }, [edits]);
  if (!task) return null;

  // Every action closes the sheet first: the row underneath shows what happens.
  const act = (run: () => unknown) => {
    onClose();
    void run();
  };
  const back = () => setView("main");

  const shown: Task = { ...task, ...meant };
  const turned = shown.dueOn !== task.dueOn || shown.lastEntryId !== task.lastEntryId;
  /** Something done to the occurrence. Only when the page has turned does the sheet wait for the answer. */
  const actOn = async (run: (occurrence: Task) => Promise<Outcome>) => {
    if (!turned) return act(() => run(shown));
    if (busy) return;
    setBusy(true);
    const outcome = await run(shown);
    if (!isOpen.current) return;
    setBusy(false);
    if (outcome.ok) onClose();
    else if (outcome.status === 409) {
      setMeant(null);
      setView("main");
    }
  };

  if (view === "done-on") {
    return (
      <DoneOnSheet
        task={shown}
        onBack={back}
        onClose={onClose}
        onPick={(day) => void actOn((occurrence) => app.actions.completeTask(occurrence, day))}
      />
    );
  }
  if (view === "postpone") {
    return (
      <PostponeSheet
        task={shown}
        onBack={back}
        onClose={onClose}
        onPick={(day) => void actOn((occurrence) => app.actions.postponeTask(occurrence, day))}
      />
    );
  }
  if (view === "delete") {
    return (
      <ConfirmSheet
        title="Aufgabe löschen?"
        confirm="Löschen"
        danger
        onConfirm={() => act(() => app.actions.deleteTask(task))}
        onCancel={back}
      >
        „{task.title}“ verschwindet aus allen Listen. Was schon erledigt wurde, bleibt im Verlauf.
      </ConfirmSheet>
    );
  }

  const status = dueStatus(task.dueOn, app.today);
  const recurring = task.kind === "recurring";
  const postponed = postponedNote(task, app.today);

  return (
    <Sheet title={task.title} onClose={onClose} className="task-sheet">
      <div className={`due-card is-${status}`}>
        <b>{dueHeadline(task.dueOn, app.today)}</b>
        <span>
          {task.dueOn === null
            ? "Steht unter „Irgendwann“, bis es erledigt ist."
            : dueDetail(task.dueOn, app.today)}
        </span>
        {postponed && <span>{postponed}</span>}
      </div>

      {task.note !== "" && <p className="task-note">{task.note}</p>}

      <Facts task={task} />

      <div className="task-manage">
        <button type="button" className="button button-quiet" onClick={() => props.onEdit(task)}>
          <Icon name="pencil" size={18} />
          Bearbeiten
        </button>
        <button type="button" className="button button-quiet is-danger" onClick={() => setView("delete")}>
          <Icon name="trash" size={18} />
          Löschen
        </button>
      </div>

      <TaskHistory task={task} onUndo={() => setMeant(null)} />

      <div className="sheet-foot">
        <button
          type="button"
          className="button button-primary button-large"
          onClick={() => void actOn((occurrence) => app.actions.completeTask(occurrence))}
          disabled={busy}
        >
          <Icon name="check" size={22} stroke={2.6} />
          Erledigt
        </button>
        <div className="task-more">
          <button type="button" className="tile-button" onClick={() => setView("done-on")}>
            <Icon name="calendar" size={20} />
            Erledigt am …
          </button>
          <button type="button" className="tile-button" onClick={() => setView("postpone")}>
            <Icon name="postpone" size={20} />
            {task.dueOn === null ? "Einplanen" : "Verschieben"}
          </button>
          {recurring && (
            <button
              type="button"
              className="tile-button"
              onClick={() => void actOn((occurrence) => app.actions.skipTask(occurrence))}
              disabled={busy}
            >
              <Icon name="skip" size={20} />
              Überspringen
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** What the task carries, as a short list. */
function Facts(props: { task: Task }) {
  const { task } = props;
  const app = useApp();
  const assignee = app.member(task.assigneeId);
  const room = app.room(task.roomId);
  const last = task.lastDone;
  const lastBy = last ? app.member(last.memberId) : null;

  // A postponed occurrence is off its grid, so the day comes from the anchor.
  const fixed = task.schedule === "fixed";
  const interval =
    task.interval === null
      ? "einmalig"
      : fixed && task.anchorOn !== null
        ? fixedScheduleLabel(task.interval, task.anchorOn)
        : intervalLabel(task.interval);

  const audience =
    task.visibility === "shared"
      ? "gemeinsam"
      : task.assigneeId === app.me.id
        ? "nur für mich"
        : `nur für ${assignee?.name ?? "die andere Person"}`;

  return (
    <dl className="facts">
      <div>
        <dt>Intervall</dt>
        <dd>
          {interval}
          {task.interval && <small>{fixed ? "fester Termin" : "ab Erledigung"}</small>}
        </dd>
      </div>
      <div>
        <dt>Zugewiesen an</dt>
        <dd>
          <span className="facts-who">
            <Avatar member={assignee} size="s" />
            {assignee?.name ?? "Egal wer"}
          </span>
          <small>{audience}</small>
        </dd>
      </div>
      {room && (
        <div>
          <dt>Bereich</dt>
          <dd>{room.name}</dd>
        </div>
      )}
      <div>
        <dt>Zuletzt erledigt</dt>
        <dd>
          {last
            ? `${agoLabel(last.doneOn, app.today)}${lastBy ? ` von ${lastBy.name}` : ""}`
            : "noch nie"}
        </dd>
      </div>
      <div>
        <dt>Erinnerung</dt>
        <dd>{!task.remind ? "aus" : task.dueOn === null ? "keine ohne Datum" : "an"}</dd>
      </div>
    </dl>
  );
}

/** How many entries the sheet shows before it asks. */
const HISTORY_SHORT = 4;

/** The task's own history, with "Rückgängig" on the entry that can still be taken back. */
function TaskHistory(props: {
  task: Task;
  /** The member took an entry back, or was told that it no longer can be. */
  onUndo: () => void;
}) {
  const { task } = props;
  const app = useApp();
  const [entries, setEntries] = useState<Completion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  /** The entry being taken back. It stays set until the list without it is there. */
  const [undoing, setUndoing] = useState<number | null>(null);

  // Read again on a new entry, and when the due date moved: then the latest
  // entry can no longer be taken back.
  useEffect(() => {
    let stale = false;
    api.taskHistory(task.id).then(
      (next) => {
        if (stale) return;
        setEntries(next);
        setFailed(false);
      },
      () => {
        if (!stale) setFailed(true);
      },
    );
    return () => {
      stale = true;
    };
  }, [task.id, task.dueOn, task.lastEntryId]);

  const undo = async (entry: Completion) => {
    setUndoing(entry.id);
    const outcome = await app.actions.undoCompletion(entry.id, task.title);
    if (!outcome.ok) setUndoing(null);
    if (outcome.ok || outcome.status === 409) props.onUndo();
  };

  if (entries === null && !failed) return null;
  const shown = all ? (entries ?? []) : (entries ?? []).slice(0, HISTORY_SHORT);

  return (
    <section className="task-history">
      <h3>Verlauf</h3>
      {entries === null ? (
        <p className="quiet">Der Verlauf lässt sich gerade nicht laden.</p>
      ) : entries.length === 0 ? (
        <p className="quiet">Hier steht, wann die Aufgabe erledigt wurde und von wem.</p>
      ) : (
        <ul className="history-list">
          {shown.map((entry) => {
            const by = app.member(entry.memberId);
            return (
              <li key={entry.id} className={`history-line is-${entry.kind}`}>
                {by ? <Avatar member={by} size="s" /> : <span className="avatar avatar-s member-either" aria-hidden />}
                <span className="history-text">
                  <b>{agoLabel(entry.doneOn, app.today)}</b> {completionLabel(entry.kind)}
                  {by ? ` von ${by.name}` : ""}
                </span>
                {entry.undoable && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => void undo(entry)}
                    disabled={undoing === entry.id}
                  >
                    Rückgängig
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {entries !== null && entries.length > HISTORY_SHORT && !all && (
        <button type="button" className="text-button" onClick={() => setAll(true)}>
          Alle {entries.length} Einträge zeigen
        </button>
      )}
    </section>
  );
}

/** A day to pick with one tap, named and dated. */
function DayButton(props: { label: string; day: IsoDate; onPick: (day: IsoDate) => void }) {
  return (
    <button type="button" className="menu-item menu-item-plain" onClick={() => props.onPick(props.day)}>
      <span className="menu-item-text">
        <b>{props.label}</b>
        <span>{fullDayLabel(props.day)}</span>
      </span>
      <Icon name="chevron" size={20} />
    </button>
  );
}

/** "Erledigt am …": it was done on an earlier day, never on a future one. */
function DoneOnSheet(props: {
  task: Task;
  onBack: () => void;
  onClose: () => void;
  onPick: (day: IsoDate) => void;
}) {
  const { task, onPick } = props;
  const { today } = useApp();
  const [day, setDay] = useState("");
  const problem =
    day === "" || !isIsoDate(day)
      ? null
      : day > today
        ? "Das Datum darf nicht in der Zukunft liegen."
        : day < FIRST_DAY
          ? "Das Datum liegt zu weit in der Vergangenheit."
          : null;
  const usable = day !== "" && isIsoDate(day) && problem === null;

  return (
    <Sheet
      title="Wann war das?"
      subtitle={task.title}
      onBack={props.onBack}
      onClose={props.onClose}
      className="pick-day"
    >
      <div className="menu-list">
        <DayButton label="Gestern" day={addDays(today, -1)} onPick={onPick} />
        <DayButton label="Vorgestern" day={addDays(today, -2)} onPick={onPick} />
      </div>
      <div className="pick-day-other">
        <DateField
          label="An einem anderen Tag"
          value={day}
          min={FIRST_DAY}
          max={today}
          onChange={setDay}
          error={problem ?? undefined}
        />
        <button
          type="button"
          className="button button-primary"
          disabled={!usable}
          onClick={() => onPick(day)}
        >
          {usable ? `Erledigt am ${dayLabel(day, today, "short")}` : "Als erledigt eintragen"}
        </button>
      </div>
    </Sheet>
  );
}

/**
 * "Verschieben": a new due date for the open occurrence only. A task without
 * a date gets its first one here.
 */
function PostponeSheet(props: {
  task: Task;
  onBack: () => void;
  onClose: () => void;
  onPick: (day: IsoDate) => void;
}) {
  const { task, onPick } = props;
  const { today } = useApp();
  const [day, setDay] = useState("");

  const someday = task.dueOn === null;
  const quick: [string, number][] = someday
    ? [
        ["Heute", 0],
        ["Morgen", 1],
        ["In einer Woche", 7],
      ]
    : [
        ["Morgen", 1],
        ["In 3 Tagen", 3],
        ["In einer Woche", 7],
      ];

  const problem =
    day === "" || !isIsoDate(day)
      ? null
      : day < today
        ? "Das Datum darf nicht in der Vergangenheit liegen."
        : day > LAST_DAY
          ? "Das Datum liegt zu weit in der Zukunft."
          : day === task.dueOn
            ? "Da ist die Aufgabe schon fällig."
            : null;
  const usable = day !== "" && isIsoDate(day) && problem === null;

  return (
    <Sheet
      title={someday ? "Wann einplanen?" : "Verschieben auf …"}
      subtitle={task.title}
      onBack={props.onBack}
      onClose={props.onClose}
      className="pick-day"
    >
      <div className="menu-list">
        {quick
          .map(([label, days]) => ({ label, day: addDays(today, days) }))
          // Moving a task to the day it is due on anyway moves nothing.
          .filter((option) => option.day !== task.dueOn)
          .map((option) => (
            <DayButton key={option.label} label={option.label} day={option.day} onPick={onPick} />
          ))}
      </div>
      <div className="pick-day-other">
        <DateField
          label="Auf einen anderen Tag"
          value={day}
          min={today}
          max={LAST_DAY}
          onChange={setDay}
          error={problem ?? undefined}
        />
        <button
          type="button"
          className="button button-primary"
          disabled={!usable}
          onClick={() => onPick(day)}
        >
          {usable
            ? `${someday ? "Einplanen" : "Verschieben"} auf den ${dayLabel(day, today, "short")}`
            : someday
              ? "Einplanen"
              : "Verschieben"}
        </button>
      </div>
      {task.schedule === "fixed" && task.interval && task.dueOn && (
        <p className="quiet">
          Das gilt nur für dieses eine Mal. Danach bleibt es beim festen Termin.
        </p>
      )}
    </Sheet>
  );
}
