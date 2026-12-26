// The app from the top: reads the state, and decides what stands in front of
// the user. The setup while the household has no members, "Wer bist du?"
// while this device has not picked one, and then the shell with its pages and
// what lies on top of them.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Member } from "../../shared/api.ts";
import { AppContext, type App as AppValue, type EditorStart } from "./AppContext.tsx";
import { AppShell, type Tab } from "./AppShell.tsx";
import { MembersContext } from "./components/Avatar.tsx";
import { BrandMark } from "./components/BrandMark.tsx";
import { Toaster } from "./components/Toaster.tsx";
import { fullDayLabel } from "./format.ts";
import { AllPage } from "./screens/AllPage.tsx";
import { DuePage } from "./screens/DuePage.tsx";
import { HistoryPage } from "./screens/HistoryPage.tsx";
import { MemberMenu, MemberPicker } from "./screens/MemberPicker.tsx";
import { SettingsPage } from "./screens/SettingsPage.tsx";
import { Setup } from "./screens/Setup.tsx";
import { TaskEditor } from "./screens/TaskEditor.tsx";
import { TaskSheet } from "./screens/TaskSheet.tsx";
import { activeMember, createStore, startSync, type Snapshot } from "./store.ts";

const store = createStore();

export function App() {
  const snapshot = useSyncExternalStore(store.subscribe, store.get);
  const { state } = snapshot;
  const me = activeMember(snapshot);

  useEffect(() => startSync(store), []);

  // The accent is the active member's colour. It is set on the root element,
  // so that sheets, which render outside the shell, wear it as well.
  const position = me?.position;
  useEffect(() => {
    if (position === undefined) delete document.documentElement.dataset.me;
    else document.documentElement.dataset.me = String(position);
  }, [position]);

  let screen;
  if (!state) {
    screen = snapshot.loadError ? (
      <main className="entry">
        <div className="entry-card">
          <BrandMark />
          <h1>{snapshot.loadError}</h1>
          <p className="entry-lead">
            Chores erreicht seinen Server gerade nicht. Es versucht es von selbst wieder.
          </p>
          <button
            type="button"
            className="button button-primary button-large"
            onClick={() => void store.actions.refresh()}
          >
            Nochmal versuchen
          </button>
        </div>
      </main>
    ) : (
      <main className="entry entry-waiting" aria-busy="true" aria-label="Chores lädt">
        <BrandMark />
      </main>
    );
  } else if (state.members.length < 2) {
    screen = <Setup onSetup={store.actions.setup} />;
  } else if (!me) {
    screen = <MemberPicker members={state.members} onPick={store.chooseMember} />;
  } else {
    screen = <Household snapshot={snapshot} me={me} />;
  }

  return (
    <MembersContext value={state?.members ?? []}>
      {screen}
      <Toaster toast={snapshot.toast} onDismiss={store.dismissToast} />
    </MembersContext>
  );
}

/** The app once it knows the household and who is holding the phone. */
function Household(props: { snapshot: Snapshot; me: Member }) {
  const { snapshot, me } = props;
  const state = snapshot.state!;
  const { leaving } = snapshot;

  const [tab, setTab] = useState<Tab>("due");
  // What lies on top of the page. Each is its own layer, so the editor can
  // open over a task's sheet and close back onto it.
  const [taskId, setTaskId] = useState<number | null>(null);
  const [editor, setEditor] = useState<EditorStart | null>(null);
  /** Counts the edits saved, for the task's sheet underneath. */
  const [edits, setEdits] = useState(0);
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);

  const app = useMemo<AppValue>(() => {
    const other = state.members.find((member) => member.id !== me.id)!;
    return {
      state,
      today: state.today,
      me,
      other,
      member: (id) => state.members.find((member) => member.id === id) ?? null,
      room: (id) => state.rooms.find((room) => room.id === id) ?? null,
      leaving,
      actions: store.actions,
      notify: store.notify,
      chooseMember: store.chooseMember,
      openTask: setTaskId,
      openEditor: (start = {}) => setEditor(start),
      openSettings: () => setSettings(true),
    };
  }, [state, me, leaving]);

  return (
    <AppContext value={app}>
      <AppShell
        tab={tab}
        onTab={setTab}
        me={me}
        onAvatar={() => setMenu(true)}
        onAdd={() => setEditor({})}
        overline={tab === "due" ? fullDayLabel(state.today) : undefined}
        offline={snapshot.offline}
      >
        {tab === "due" ? <DuePage /> : tab === "all" ? <AllPage /> : <HistoryPage />}
      </AppShell>

      {taskId !== null && (
        <TaskSheet
          taskId={taskId}
          onClose={() => setTaskId(null)}
          onEdit={(task) => setEditor({ task })}
          covered={editor !== null}
          edits={edits}
        />
      )}
      {editor && (
        <TaskEditor
          start={editor}
          onClose={() => setEditor(null)}
          onSaved={() => setEdits((n) => n + 1)}
          onGone={() => {
            setEditor(null);
            setTaskId(null);
          }}
        />
      )}
      {menu && (
        <MemberMenu
          members={state.members}
          activeId={me.id}
          onPick={(id) => {
            store.chooseMember(id);
            setMenu(false);
          }}
          onSettings={() => {
            setMenu(false);
            setSettings(true);
          }}
          onClose={() => setMenu(false)}
        />
      )}
      {settings && <SettingsPage onClose={() => setSettings(false)} />}
    </AppContext>
  );
}
