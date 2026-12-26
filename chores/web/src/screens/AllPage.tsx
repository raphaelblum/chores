// The overview (tab "Alle", SPEC "Screens" 5): every open task the member may
// see, grouped by room, with its interval, its next due date and when it was
// last done. The search field filters while it is being typed in.
//
// A window with room for it shows the rooms in two columns that read like a
// newspaper's: down the left one, then down the right one.
import { useId, useRef, useState } from "react";
import { useApp } from "../AppContext.tsx";
import { PageTools } from "../AppShell.tsx";
import { AddButton } from "../components/AddButton.tsx";
import { Icon } from "../components/icons.tsx";
import { OthersTasks, useShowOther } from "../components/OthersTasks.tsx";
import { TaskRow } from "../components/TaskRow.tsx";
import { settleColumns, useColumns, useWide, type Placement } from "../layout.ts";
import { groupByRoom, searchTasks, shownTasks, type RoomGroup } from "../tasks.ts";

export function AllPage() {
  const app = useApp();
  const { state, me } = app;
  const [query, setQuery] = useState("");
  const [showOther, setShowOther] = useShowOther();
  const wide = useWide();
  const columns = useColumns();

  const shown = shownTasks(state.tasks, { activeId: me.id, filter: "all", showOther });
  const found = searchTasks(shown, state.rooms, query);
  const groups = groupByRoom(found, state.rooms);

  // Which column a room stands in is settled once for what the member asked
  // to see, not with every tick: a room must not jump to the other side
  // because a row left it, or a room next to it.
  const [placed, setPlaced] = useState<Placement<RoomKey> | null>(null);
  const placement = settleColumns(
    placed,
    // A room is its heading and its rows.
    groups.map((group) => ({ key: roomKey(group), height: group.tasks.length + 1 })),
    columns,
    JSON.stringify([columns, query.trim(), showOther]),
  );
  if (placement !== placed) setPlaced(placement);

  if (state.tasks.length === 0) {
    return (
      <div className="page">
        <section className="welcome">
          <h2>Noch keine Aufgaben</h2>
          <p>
            Hier stehen später alle offenen Aufgaben, nach Bereichen geordnet. Vorschläge für den
            Anfang findest du unter „Fällig“.
          </p>
        </section>
        {/* A wide window has the same button in its bar. */}
        {!wide && <AddButton label="Neue Aufgabe" onClick={() => app.openEditor()} />}
      </div>
    );
  }

  const search = shown.length > 0 && <SearchField value={query} onChange={setQuery} />;

  return (
    <div className="page">
      {wide ? <PageTools>{search}</PageTools> : search}

      <div className="page-columns">
        {Array.from({ length: columns }, (_, column) => (
          <div key={column} className="page-column">
            {groups
              .filter((group) => placement.columnOf.get(roomKey(group)) === column)
              .map((group) => (
                <RoomSection key={roomKey(group)} group={group} />
              ))}
          </div>
        ))}
      </div>

      {found.length === 0 && (
        <section className="nothing" role="status">
          {shown.length === 0 ? (
            <h2>Für dich ist nichts offen</h2>
          ) : (
            <>
              <h2>Nichts gefunden</h2>
              <p>Zu „{query.trim()}“ gibt es hier keine offene Aufgabe.</p>
            </>
          )}
        </section>
      )}

      <OthersTasks checked={showOther} onChange={setShowOther} />
      <AddButton onClick={() => app.openEditor()} />
    </div>
  );
}

type RoomKey = number | "none";
const roomKey = (group: RoomGroup): RoomKey => group.room?.id ?? "none";

function SearchField(props: { value: string; onChange: (value: string) => void }) {
  const { value, onChange } = props;
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="field-box search" role="search">
      <Icon name="search" size={20} />
      <input
        ref={input}
        className="field-input"
        type="search"
        aria-label="Aufgaben durchsuchen"
        placeholder="Titel, Notiz oder Bereich"
        autoComplete="off"
        enterKeyHint="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // The list is filtered already; what is left to do is to put the keyboard away.
          if (event.key === "Enter") input.current?.blur();
        }}
      />
      {value !== "" && (
        <button
          type="button"
          className="icon-button"
          aria-label="Suche leeren"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          <Icon name="close" size={20} />
        </button>
      )}
    </div>
  );
}

/** One room with its tasks. */
function RoomSection(props: { group: RoomGroup }) {
  const { room, tasks } = props.group;
  const app = useApp();
  const id = useId();
  return (
    <section className="group" aria-labelledby={id}>
      <h2 className="group-head" id={id}>
        {room?.name ?? "Ohne Bereich"}
        <span className="count">{tasks.length}</span>
      </h2>
      <ul className="task-list">
        {tasks.map((task) => (
          <TaskRow
            key={`${task.id}:${task.dueOn}`}
            task={task}
            leaving={app.leaving.get(task.id)}
            onOpen={(t) => app.openTask(t.id)}
            onComplete={(t) => void app.actions.completeTask(t)}
            hideRoom
            showLastDone
          />
        ))}
      </ul>
    </section>
  );
}
