// The editor for a new task and for an existing one (SPEC "Screens" 4): every
// field of `TaskInput`. The form's data and its rules live in draft.ts; this
// is what it looks like.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { IntervalUnit, Task, TaskInput } from "../../../shared/api.ts";
import { addDays } from "../../../shared/dates.ts";
import type { FieldErrors } from "../api.ts";
import { useApp, type EditorStart } from "../AppContext.tsx";
import { Avatar } from "../components/Avatar.tsx";
import { ConfirmSheet } from "../components/Confirm.tsx";
import {
  Banner,
  ChipButton,
  Choice,
  DateField,
  Switch,
  TextArea,
  TextField,
  type Option,
} from "../components/fields.tsx";
import { Icon } from "../components/icons.tsx";
import { Subpage } from "../components/Subpage.tsx";
import {
  changesOf,
  draftOf,
  gridOf,
  inputOf,
  INTERVAL_PRESETS,
  INTERVAL_UNITS,
  intervalOf,
  LAST_DAY,
  MAX_INTERVAL,
  MAX_NOTE,
  MAX_ROOM,
  MAX_TITLE,
  newDraft,
  problemsOf,
  sameDraft,
  withAudience,
  withInterval,
  withKind,
  type TaskDraft,
} from "../draft.ts";
import {
  dueNote,
  everyWord,
  intervalLabel,
  possessive,
  scheduleSentence,
  scheduleExample,
  unitLabel,
} from "../format.ts";

const KINDS = [
  { value: "recurring", label: "Wiederkehrend" },
  { value: "one_off", label: "Einmalig" },
] as const;

/** The fields whose problems are shown next to them; any other goes into the banner. */
const SHOWN_FIELDS: readonly (keyof TaskInput)[] = [
  "title",
  "note",
  "roomId",
  "interval",
  "dueOn",
  "assigneeId",
];

export function TaskEditor(props: {
  start: EditorStart;
  onClose: () => void;
  /** Runs before `onClose` when an existing task was changed. */
  onSaved: () => void;
  /** The task was done or deleted on the other phone: there is nothing left to edit. */
  onGone: () => void;
}) {
  const { start, onClose, onSaved, onGone } = props;
  const app = useApp();
  const { state, today, me, other } = app;
  const task: Task | null = "task" in start ? start.task : null;

  const [initial] = useState<TaskDraft>(() =>
    task ? draftOf(task) : newDraft(today, "start" in start ? start.start : undefined),
  );
  const [draft, setDraft] = useState(initial);
  /** Problems show once saving was tried, not while the first letters are typed. */
  const [checked, setChecked] = useState(false);
  const [refused, setRefused] = useState<{ error: string; fields: FieldErrors } | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The room being added; it is part of what saving saves. */
  const [newRoom, setNewRoom] = useState<NewRoom | null>(null);
  const [addingRoom, setAddingRoom] = useState(false);
  /** Counts the tries, to move the focus to the first problem after each. */
  const [tries, setTries] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  /** Somebody chose the date: it came with the task or the start, or was set here. */
  const ownDate = useRef(task !== null || ("start" in start && start.start?.dueOn !== undefined));
  /** The server missed a date the member didn't change: the other phone took it away. */
  const dateMissed = useRef(false);
  /** Who a shared task was assigned to, kept while the task is personal for a moment. */
  const sharedAssignee = useRef(initial.visibility === "shared" ? initial.assigneeId : null);

  const change = (next: TaskDraft) => {
    setDraft(next);
    // What the server refused has been answered by changing something.
    setRefused(null);
  };
  // On top of the latest draft: a new room arrives after a request, and what
  // was typed meanwhile must stay.
  const set = (patch: Partial<TaskDraft>) => {
    setDraft((before) => ({ ...before, ...patch }));
    setRefused(null);
  };
  const setDueOn = (dueOn: string) => {
    ownDate.current = true;
    set({ dueOn });
  };

  // A room the other phone deleted meanwhile can't be kept. What the server
  // said about it stays on the screen.
  const roomGone = draft.roomId !== null && !state.rooms.some((room) => room.id === draft.roomId);
  useEffect(() => {
    if (roomGone) setDraft((before) => ({ ...before, roomId: null }));
  }, [roomGone]);

  const problems = checked ? problemsOf(draft) : {};
  const errorOf = (field: keyof TaskInput) => problems[field] ?? refused?.fields[field];

  useEffect(() => {
    if (tries === 0) return;
    const first = body.current?.querySelector<HTMLElement>(
      ".has-error input:not([type='radio']), .has-error textarea, .has-error input",
    );
    first?.focus();
    first?.scrollIntoView({ block: "center" });
  }, [tries]);

  /** Creates the room that was typed and picks it. Null when it didn't work, which is then said. */
  const addRoom = async (): Promise<number | null> => {
    if (newRoom === null || addingRoom) return null;
    const name = newRoom.name.trim();
    if (name === "") {
      setNewRoom({ ...newRoom, problem: "Wie heißt der Bereich?" });
      return null;
    }
    setAddingRoom(true);
    const outcome = await app.actions.createRoom(name);
    setAddingRoom(false);
    if (!outcome.ok) {
      // Anything but a refused name was said in a toast.
      setNewRoom({ ...newRoom, problem: outcome.fields.name });
      return null;
    }
    set({ roomId: outcome.value.id });
    setNewRoom(null);
    return outcome.value.id;
  };

  const save = async () => {
    if (busy || addingRoom) return;
    const roomTyped = newRoom !== null && newRoom.name.trim() !== "";
    if (task && !roomTyped && sameDraft(draft, initial)) return onClose();
    setChecked(true);
    setRefused(null);
    if (Object.keys(problemsOf(draft)).length > 0) {
      setTries(tries + 1);
      return;
    }
    setBusy(true);
    let final = draft;
    if (roomTyped) {
      // Typed but not confirmed with "Anlegen": it was meant all the same.
      const roomId = await addRoom();
      if (roomId === null) {
        setBusy(false);
        setTries(tries + 1);
        return;
      }
      final = { ...draft, roomId };
    }
    const input = inputOf(final);
    const outcome = task
      ? await app.actions.updateTask(task.id, {
          ...changesOf(final, initial),
          ...(dateMissed.current ? { dueOn: input.dueOn } : {}),
        })
      : await app.actions.createTask(input);
    setBusy(false);
    if (outcome.ok) {
      if (task) onSaved();
      onClose();
      // The other phone may have moved the task meanwhile; then the server kept that date.
      const saved = task ? outcome.value.tasks.find((t) => t.id === task.id) : undefined;
      const savedDueOn = saved ? saved.dueOn : input.dueOn;
      app.notify(`${task ? "Gespeichert" : "Angelegt"}: ${input.title}`, {
        detail: savedDueOn
          ? dueNote(savedDueOn, outcome.value.today)
          : "Steht unter „Irgendwann“",
      });
    } else if (Object.keys(outcome.fields).length > 0) {
      setRefused({ error: outcome.error, fields: outcome.fields });
      // Saved again, the date the field shows is meant.
      if (outcome.fields.dueOn) dateMissed.current = true;
      setTries(tries + 1);
    } else if (task && (outcome.status === 404 || outcome.status === 409)) {
      onGone();
    }
    // Anything else was said in a toast; the editor stays as it is.
  };

  const leave = () => {
    if (busy) return;
    if (sameDraft(draft, initial) && !newRoom?.name.trim()) onClose();
    else setAsking(true);
  };

  const recurring = draft.kind === "recurring";
  const interval = intervalOf(draft);
  const dueOn = draft.dueOn === "" ? null : draft.dueOn;
  const summary = scheduleSentence(
    { kind: draft.kind, interval, schedule: draft.schedule, dueOn, grid: gridOf(draft, task) },
    today,
  );
  const unnamed = refused && !SHOWN_FIELDS.some((field) => refused.fields[field]);

  // ---- Options ----

  const presetIndex = draft.customInterval
    ? -1
    : INTERVAL_PRESETS.findIndex((p) => p.count === interval?.count && p.unit === interval?.unit);
  const intervalOptions: Option<number>[] = [
    ...INTERVAL_PRESETS.map((preset, index) => ({ value: index, label: intervalLabel(preset) })),
    { value: -1, label: "Eigenes …" },
  ];

  const example = (schedule: "after_completion" | "fixed") =>
    interval && dueOn
      ? scheduleExample(schedule, interval, dueOn, today, gridOf({ ...draft, schedule }, task) ?? undefined)
      : null;
  const scheduleOptions = [
    {
      value: "after_completion",
      label: "Ab Erledigung",
      detail: (
        <>
          Die Zeit läuft ab dem Tag, an dem es erledigt wurde. Richtig für Wartung: Wer später
          putzt, ist auch später wieder dran.
          <i>{example("after_completion")}</i>
        </>
      ),
    },
    {
      value: "fixed",
      label: "Fester Termin",
      detail: (
        <>
          Der Termin bleibt, wo er ist, egal wann es erledigt wurde. Richtig für alles mit festem
          Tag, etwa die Müllabfuhr.
          <i>{example("fixed")}</i>
        </>
      ),
    },
  ] as const;

  const audience: "shared" | number = draft.visibility === "shared" ? "shared" : (draft.assigneeId ?? me.id);
  const audienceOptions: Option<"shared" | number>[] = [
    // Without a mark: the two-person mark means "Egal wer", which is an
    // assignee, and this is about who the task concerns.
    { value: "shared", label: "Gemeinsam" },
    {
      value: me.id,
      label: (
        <>
          <Avatar member={me} size="s" />
          Nur für mich
        </>
      ),
    },
    {
      value: other.id,
      label: (
        <>
          <Avatar member={other} size="s" />
          Nur für {other.name}
        </>
      ),
    },
  ];
  const audienceHint =
    draft.visibility === "shared"
      ? undefined
      : draft.assigneeId === me.id
        ? `${other.name} sieht die Aufgabe nur mit dem Häkchen „Auch ${possessive(me.name)} Aufgaben zeigen“.`
        : `Du siehst die Aufgabe nur mit dem Häkchen „Auch ${possessive(other.name)} Aufgaben zeigen“.`;

  const assigneeOptions: Option<number | null>[] = [
    {
      value: null,
      label: (
        <>
          <Avatar member={null} size="s" />
          Egal wer
        </>
      ),
    },
    ...[me, other].map((member) => ({
      value: member.id,
      label: (
        <>
          <Avatar member={member} size="s" />
          {member.name}
        </>
      ),
    })),
  ];

  // Who the reminder would go to, and whether it can reach anyone.
  const reminded = draft.assigneeId === null ? state.members : state.members.filter((m) => m.id === draft.assigneeId);
  const reachable = reminded.some((member) => member.notifyService !== null && !member.notifyBroken);
  const remindHint =
    dueOn === null
      ? "Ohne Datum gibt es keine Erinnerung."
      : !reachable
        ? "Dafür muss in den Einstellungen ein Handy verknüpft sein."
        : dueOn > today
          ? `Eine Nachricht aufs Handy um ${state.settings.reminderTime} Uhr, wenn die Aufgabe fällig wird.`
          : `Eine Nachricht aufs Handy um ${state.settings.reminderTime} Uhr oder, wenn es schon später ist, in ein paar Minuten.`;

  return (
    <Subpage
      title={task ? "Bearbeiten" : "Neue Aufgabe"}
      back="Abbrechen"
      onBack={leave}
      body={body}
      className="editor"
      foot={
        <button
          type="button"
          className="button button-primary button-large"
          onClick={() => void save()}
          disabled={busy || addingRoom}
        >
          {task ? "Speichern" : "Aufgabe anlegen"}
        </button>
      }
    >
      {unnamed && <Banner>{refused.error}</Banner>}

      {/* What is typed while the task is being saved would be lost. */}
      <fieldset className="fields" disabled={busy}>
        <TextField
          label="Titel"
          value={draft.title}
          onChange={(title) => set({ title })}
          maxLength={MAX_TITLE}
          autoFocus={!task && draft.title === ""}
          enterKeyHint="done"
          error={errorOf("title")}
        />

        <Choice
          label="Art"
          hideLabel
          look="segmented"
          options={KINDS}
          value={draft.kind}
          onChange={(kind) => change(withKind(draft, kind, today, ownDate.current))}
        />

        {recurring && (
          <Choice
            label="Wie oft?"
            options={intervalOptions}
            value={presetIndex}
            onChange={(index) => {
              const preset = INTERVAL_PRESETS[index];
              if (preset) change(withInterval(draft, preset, false));
              else change({ ...draft, customInterval: true });
            }}
            error={draft.customInterval ? undefined : errorOf("interval")}
          />
        )}

        {recurring && draft.customInterval && (
          <CustomInterval
            count={draft.intervalCount}
            unit={draft.intervalUnit}
            onChange={(intervalCount, intervalUnit) => set({ intervalCount, intervalUnit })}
            error={errorOf("interval")}
          />
        )}

        <DateField
          label={recurring ? (task ? "Nächstes Mal fällig am" : "Zum ersten Mal fällig am") : "Fällig am"}
          value={draft.dueOn}
          max={LAST_DAY}
          onChange={setDueOn}
          error={errorOf("dueOn")}
        >
          {!recurring && (
            <ChipButton pressed={draft.dueOn === ""} onClick={() => setDueOn("")}>
              Irgendwann
            </ChipButton>
          )}
          <ChipButton pressed={draft.dueOn === today} onClick={() => setDueOn(today)}>
            Heute
          </ChipButton>
          <ChipButton
            pressed={draft.dueOn === addDays(today, 1)}
            onClick={() => setDueOn(addDays(today, 1))}
          >
            Morgen
          </ChipButton>
        </DateField>

        {recurring && (
          <Choice
            label="Und danach?"
            look="cards"
            options={scheduleOptions}
            value={draft.schedule}
            onChange={(schedule) => set({ schedule })}
          />
        )}

        {summary && (
          <p className="editor-summary" aria-live="polite">
            <Icon name={recurring ? "repeat" : "calendar"} size={18} />
            <span>{summary}</span>
          </p>
        )}

        <RoomChoice
          value={draft.roomId}
          onChange={(roomId) => set({ roomId })}
          error={errorOf("roomId")}
          adding={newRoom}
          onAdding={setNewRoom}
          onAdd={addRoom}
          busy={addingRoom}
        />

        <Choice
          label="Für wen?"
          options={audienceOptions}
          value={audience}
          onChange={(next) => {
            if (draft.visibility === "shared") sharedAssignee.current = draft.assigneeId;
            change(withAudience(draft, next, sharedAssignee.current));
          }}
          hint={audienceHint}
          error={draft.visibility === "personal" ? errorOf("assigneeId") : undefined}
        />

        {draft.visibility === "shared" && (
          <Choice
            label="Zugewiesen an"
            options={assigneeOptions}
            value={draft.assigneeId}
            onChange={(assigneeId) => set({ assigneeId })}
            error={errorOf("assigneeId")}
          />
        )}

        <TextArea
          label="Notiz"
          value={draft.note}
          onChange={(note) => set({ note })}
          maxLength={MAX_NOTE}
          hint="Wie es geht, wo etwas liegt, worauf zu achten ist."
          error={errorOf("note")}
        />

        <Switch
          label="Erinnern"
          hint={remindHint}
          checked={draft.remind && dueOn !== null}
          disabled={dueOn === null}
          onChange={(remind) => set({ remind })}
        />

      </fieldset>

      {asking && (
        <ConfirmSheet
          title="Änderungen verwerfen?"
          confirm="Verwerfen"
          cancel="Weiter bearbeiten"
          danger
          onConfirm={onClose}
          onCancel={() => setAsking(false)}
        >
          Was du hier eingegeben hast, ist noch nicht gespeichert.
        </ConfirmSheet>
      )}
    </Subpage>
  );
}

/** "Alle [3] [Monate]", "Jede [1] [Woche]": an interval that is none of the presets. */
function CustomInterval(props: {
  count: string;
  unit: IntervalUnit;
  onChange: (count: string, unit: IntervalUnit) => void;
  error?: string;
}) {
  const { count, unit, onChange, error } = props;
  // While the field is empty the row speaks of several.
  const number = Number(count) === 1 ? 1 : 2;
  const below = `${useId()}-below`;
  return (
    <fieldset className={`field custom-interval ${error ? "has-error" : ""}`}>
      <legend className="visually-hidden">Eigenes Intervall</legend>
      <div className="custom-interval-row">
        <span aria-hidden>{everyWord(unit, number)}</span>
        <input
          className="field-input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={3}
          aria-label={`Anzahl, 1 bis ${MAX_INTERVAL}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? below : undefined}
          value={count}
          onChange={(event) => onChange(event.target.value, unit)}
          onFocus={(event) => event.target.select()}
        />
        <select
          className="field-input"
          aria-label="Einheit"
          value={unit}
          onChange={(event) => onChange(count, event.target.value as IntervalUnit)}
        >
          {INTERVAL_UNITS.map((option) => (
            <option key={option} value={option}>
              {unitLabel(option, number)}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p className="field-error" id={below} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** A room that is being typed in the editor. */
interface NewRoom {
  name: string;
  problem?: string;
}

/** The task's room, with a way to add one that is missing without leaving the editor. */
function RoomChoice(props: {
  value: number | null;
  onChange: (roomId: number | null) => void;
  error?: string;
  /** Null while the field for a new room is closed. */
  adding: NewRoom | null;
  onAdding: (room: NewRoom | null) => void;
  /** Creates the room; answers its id, or null when it didn't work. */
  onAdd: () => Promise<number | null>;
  busy: boolean;
}) {
  const app = useApp();
  const { adding, onAdding, busy } = props;
  const problem = adding?.problem;
  const below = `${useId()}-below`;
  const box = useRef<HTMLDivElement>(null);
  /** The field is gone once the room exists; the focus goes on to the room it made. */
  const [added, setAdded] = useState(0);
  useEffect(() => {
    if (added > 0) box.current?.querySelector<HTMLElement>("input:checked")?.focus();
  }, [added]);

  const options: Option<number | null>[] = [
    { value: null, label: "Kein Bereich" },
    ...app.state.rooms.map((room) => ({ value: room.id, label: room.name })),
  ];

  const add = async () => {
    if ((await props.onAdd()) !== null) setAdded(added + 1);
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void add();
    } else if (event.key === "Escape") {
      // Closes the field, not the editor around it.
      event.preventDefault();
      onAdding(null);
    }
  };

  return (
    <div className="room-choice" ref={box}>
      <Choice
        label="Bereich"
        options={options}
        value={props.value}
        onChange={props.onChange}
        error={props.error}
      >
        {adding === null && (
          <ChipButton onClick={() => onAdding({ name: "" })}>
            <Icon name="plus" size={16} stroke={2.4} />
            Neuer Bereich
          </ChipButton>
        )}
      </Choice>
      {adding !== null && (
        <div className={`field new-room ${problem ? "has-error" : ""}`}>
          <div className="new-room-row">
            <input
              className="field-input"
              type="text"
              aria-label="Name des neuen Bereichs"
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? below : undefined}
              value={adding.name}
              maxLength={MAX_ROOM}
              autoFocus
              autoComplete="off"
              enterKeyHint="done"
              // While it is being created the name is on its way already.
              readOnly={busy}
              onChange={(event) => onAdding({ name: event.target.value })}
              onKeyDown={onKey}
            />
            <button type="button" className="button button-primary" onClick={() => void add()} disabled={busy}>
              Anlegen
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Doch kein neuer Bereich"
              onClick={() => onAdding(null)}
              disabled={busy}
            >
              <Icon name="close" size={20} />
            </button>
          </div>
          {problem && (
            <p className="field-error" id={below} role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
