// The start screen (tab "Fällig", SPEC "Screens" 2): what to do now and soon,
// in the groups Überfällig, Heute, Diese Woche, Später (collapsed) and
// Irgendwann. A household without any task is offered suggestions instead.
//
// A window with room for two columns shows what is due now on the left and
// what comes later on the right, whatever there is of either: the page is laid
// out by the window, not by what is on it (layout.ts).
import { useId, useState } from "react";
import type { Task } from "../../../shared/api.ts";
import { addDays } from "../../../shared/dates.ts";
import type { DueStatus } from "../../../shared/schedule.ts";
import { useApp } from "../AppContext.tsx";
import { PageTools } from "../AppShell.tsx";
import { AddButton } from "../components/AddButton.tsx";
import { Choice } from "../components/fields.tsx";
import { Icon } from "../components/icons.tsx";
import { OthersTasks, useShowOther } from "../components/OthersTasks.tsx";
import { TaskRow } from "../components/TaskRow.tsx";
import { dueLabel, intervalLabel } from "../format.ts";
import { useColumns, useWide } from "../layout.ts";
import { isBoolean, recall, remember } from "../storage.ts";
import { openSuggestions, suggestionStart, type Suggestion } from "../suggestions.ts";
import {
  GROUP_TITLES,
  groupByDue,
  shownTasks,
  type DueGroup,
  type Filter,
} from "../tasks.ts";

const isFilter = (value: unknown): value is Filter => value === "all" || value === "mine";

const FILTERS = [
  { value: "all", label: "Alle" },
  { value: "mine", label: "Meine" },
] as const;

/** What is to do now: the left column of a wide window. */
const NOW: readonly DueStatus[] = ["overdue", "today"];

export function DuePage() {
  const app = useApp();
  const { state, today, me } = app;

  // How a member likes their list is a habit of whoever holds this phone, so
  // the browser keeps it.
  const [filter, setFilter] = useState<Filter>(() => recall("filter", isFilter) ?? "all");
  const [showOther, setShowOther] = useShowOther();
  const [laterOpen, setLaterOpen] = useState(false);
  const [ideasHidden, setIdeasHidden] = useState(() => recall("ideas-hidden", isBoolean) ?? false);
  /** Null until the member folds or unfolds the suggestions themselves. */
  const [ideasOpen, setIdeasOpen] = useState<boolean | null>(null);
  const wide = useWide();
  const split = useColumns() === 2;

  const ideas = openSuggestions(state.tasks);

  if (state.tasks.length === 0) {
    return (
      <div className="page">
        <div className="page-columns">
          <div className="page-column">
            <section className="welcome">
              <h2>Noch ist nichts zu tun</h2>
              <p>
                Hier sind ein paar Dinge, die man gern vergisst. Tippe eins an, passe es an und
                speichere es.
              </p>
            </section>
            {split && <AddButton label="Eigene Aufgabe" onClick={() => app.openEditor()} />}
          </div>
          <div className="page-column">
            <SuggestionList suggestions={ideas} />
          </div>
        </div>
        {!split && <AddButton label="Eigene Aufgabe" onClick={() => app.openEditor()} />}
      </div>
    );
  }

  const shown = shownTasks(state.tasks, { activeId: me.id, filter, showOther });
  const groups = groupByDue(shown, today);
  const now = groups.filter((group) => NOW.includes(group.status));
  const upcoming = groups.filter((group) => !NOW.includes(group.status));

  const filterChoice = (
    <Choice
      label="Welche Aufgaben?"
      hideLabel
      look="segmented"
      options={FILTERS}
      value={filter}
      onChange={(next) => {
        setFilter(next);
        remember("filter", next);
      }}
    />
  );
  const section = (group: DueGroup) => (
    <GroupSection
      key={group.status}
      group={group}
      open={group.status !== "later" || laterOpen}
      onToggle={group.status === "later" ? () => setLaterOpen(!laterOpen) : undefined}
    />
  );
  const ideasGroup = !ideasHidden && ideas.length > 0 && (
    <Ideas
      suggestions={ideas}
      // Alone in its column it would be a heading and nothing else, so there it starts unfolded.
      open={ideasOpen ?? (split && upcoming.length === 0)}
      onToggle={setIdeasOpen}
      onHide={() => {
        setIdeasHidden(true);
        remember("ideas-hidden", true);
      }}
    />
  );

  return (
    <div className="page">
      {wide ? <PageTools>{filterChoice}</PageTools> : filterChoice}

      <div className="page-columns">
        <div className="page-column">
          {now.length === 0 && <AllClear groups={groups} mine={filter === "mine"} />}
          {(split ? now : groups).map(section)}
        </div>
        {split && (
          <div className="page-column">
            {upcoming.map(section)}
            {ideasGroup}
          </div>
        )}
      </div>

      {/* Under "Meine" the other member's tasks never show, so there is nothing to tick. */}
      {filter === "all" && <OthersTasks checked={showOther} onChange={setShowOther} />}
      {!split && ideasGroup}
      <AddButton onClick={() => app.openEditor()} />
    </div>
  );
}

/** One group of the start screen. "Später" is folded until it is tapped. */
function GroupSection(props: { group: DueGroup; open: boolean; onToggle?: () => void }) {
  const { group, open, onToggle } = props;
  const app = useApp();
  const id = useId();
  const title = GROUP_TITLES[group.status];
  const count = <span className="count">{group.tasks.length}</span>;

  return (
    <section className={`group group-${group.status}`} aria-labelledby={id}>
      <h2 className="group-head" id={id}>
        {onToggle ? (
          <button type="button" className="group-toggle" aria-expanded={open} onClick={onToggle}>
            {title}
            {count}
            <Icon name="down" size={20} />
          </button>
        ) : (
          <>
            {title}
            {count}
          </>
        )}
      </h2>
      {open && (
        <ul className="task-list">
          {group.tasks.map((task) => (
            <TaskRow
              // A recurring task that moved on is a new row, in the same group or another.
              key={`${task.id}:${task.dueOn}`}
              task={task}
              leaving={app.leaving.get(task.id)}
              onOpen={(t) => app.openTask(t.id)}
              onComplete={(t) => void app.actions.completeTask(t)}
              onTomorrow={
                NOW.includes(group.status)
                  ? (t) => void app.actions.postponeTask(t, addDays(app.today, 1))
                  : undefined
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}

const UPCOMING: readonly DueStatus[] = ["soon", "later"];

/** Nothing is overdue or due today: say so, and what comes next. */
function AllClear(props: { groups: DueGroup[]; mine: boolean }) {
  const app = useApp();
  const next: Task | undefined = props.groups.find((group) => UPCOMING.includes(group.status))?.tasks[0];
  const empty = props.groups.length === 0;

  return (
    <section className="all-clear">
      <span className="all-clear-mark" aria-hidden>
        <Icon name="check" size={26} stroke={2.6} />
      </span>
      <div>
        <h2>{empty ? "Für dich steht nichts an" : "Heute steht nichts an"}</h2>
        {next ? (
          <p>
            Als Nächstes: {next.title}, {dueLabel(next.dueOn, app.today, "long")}.
          </p>
        ) : empty && props.mine ? (
          <p>Unter „Alle“ siehst du, was sonst noch offen ist.</p>
        ) : null}
      </div>
    </section>
  );
}

/** The suggestions as a list; tapping one opens the editor prefilled. */
function SuggestionList(props: { suggestions: readonly Suggestion[] }) {
  const app = useApp();
  return (
    <ul className="suggestions">
      {props.suggestions.map((suggestion) => (
        <li key={suggestion.title}>
          <button
            type="button"
            className="suggestion"
            onClick={() => app.openEditor({ start: suggestionStart(suggestion, app.state.rooms) })}
          >
            <span className="suggestion-text">
              <b>{suggestion.title}</b>
              <span>
                {intervalLabel(suggestion.interval)}
                {suggestion.room && app.state.rooms.some((room) => room.name === suggestion.room)
                  ? ` · ${suggestion.room}`
                  : ""}
              </span>
            </span>
            <span className="suggestion-add" aria-hidden>
              <Icon name="plus" size={18} stroke={2.4} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The suggestions a household with tasks hasn't taken yet: folded away at the
 * end of the list, so more of them can be picked later, until the device says
 * it has seen enough.
 */
function Ideas(props: {
  suggestions: readonly Suggestion[];
  open: boolean;
  onToggle: (open: boolean) => void;
  onHide: () => void;
}) {
  const { open } = props;
  const id = useId();

  return (
    <section className="group ideas" aria-labelledby={id}>
      <h2 className="group-head" id={id}>
        <button type="button" className="group-toggle" aria-expanded={open} onClick={() => props.onToggle(!open)}>
          Vorschläge
          <span className="count">{props.suggestions.length}</span>
          <Icon name="down" size={20} />
        </button>
      </h2>
      {open && (
        <>
          <SuggestionList suggestions={props.suggestions} />
          <button type="button" className="text-button ideas-hide" onClick={props.onHide}>
            Vorschläge nicht mehr zeigen
          </button>
        </>
      )}
    </section>
  );
}
