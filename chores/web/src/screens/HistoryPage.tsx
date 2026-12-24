// The history (tab "Verlauf", SPEC "Screens" 6): what was done or skipped,
// newest first and grouped by day, with who did it and "Rückgängig" where it
// still applies. How the pages fit together is in history.ts.
import { useEffect, useId, useRef, useState } from "react";
import type { Completion, HistoryPage as Page } from "../../../shared/api.ts";
import { api, message } from "../api.ts";
import { useApp } from "../AppContext.tsx";
import { Avatar } from "../components/Avatar.tsx";
import { completionLabel, pastDayHeading } from "../format.ts";
import { groupByDay, readHistory, withFresh, withOlder, type HistoryDay } from "../history.ts";

/** How long after a failed read the page tries again by itself. */
const RETRY_MS = 15_000;

export function HistoryPage() {
  const app = useApp();
  const [loaded, setLoaded] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  /** Counts the reads asked for by hand, on top of those a new state brings. */
  const [round, setRound] = useState(0);
  const reread = () => setRound((n) => n + 1);

  // What is loaded, for requests that were sent before it changed.
  const latest = useRef<Page | null>(null);
  const show = (next: Page) => {
    latest.current = next;
    setLoaded(next);
  };

  // Whatever changed the state may have changed the history. The list stays
  // on the screen until the new one is there.
  useEffect(() => {
    let stale = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const before = latest.current;
    readHistory(api.history, before).then(
      (fresh) => {
        if (stale) return;
        show(before && latest.current ? withFresh(latest.current, fresh, before.next) : fresh);
        setError(null);
      },
      (err: unknown) => {
        if (stale) return;
        setError(message(err));
        retry = setTimeout(reread, RETRY_MS);
      },
    );
    return () => {
      stale = true;
      clearTimeout(retry);
    };
  }, [app.state, round]);

  const loadOlder = async () => {
    if (loadingOlder || !loaded || loaded.next === null) return;
    setLoadingOlder(true);
    try {
      const older = await api.history({ before: loaded.next });
      show(withOlder(latest.current ?? loaded, older));
    } catch (err) {
      app.notify(message(err), { tone: "error" });
    } finally {
      setLoadingOlder(false);
    }
  };

  /** Answers whether it was taken back. */
  const undo = async (entry: Completion) => {
    const outcome = await app.actions.undoCompletion(entry.id, entry.taskTitle);
    // Refused: the list was out of date, even if the state wasn't.
    if (!outcome.ok) reread();
    return outcome.ok;
  };

  if (loaded === null) {
    return (
      <div className="page">
        {error === null ? (
          <p className="history-waiting">Der Verlauf wird geladen …</p>
        ) : (
          <section className="nothing" role="alert">
            <h2>Der Verlauf lässt sich gerade nicht laden</h2>
            <p>{error}</p>
            <button type="button" className="button" onClick={reread}>
              Nochmal versuchen
            </button>
          </section>
        )}
      </div>
    );
  }

  if (loaded.entries.length === 0) {
    return (
      <div className="page">
        <section className="welcome">
          <h2>Noch nichts erledigt</h2>
          <p>Sobald jemand eine Aufgabe abhakt, steht hier, was es war, wann und wer es war.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      {groupByDay(loaded.entries).map((day) => (
        <DaySection key={day.day} day={day} onUndo={undo} />
      ))}
      {loaded.next !== null && (
        <button
          type="button"
          className="button history-older"
          onClick={() => void loadOlder()}
          disabled={loadingOlder}
        >
          {loadingOlder ? "Wird geladen …" : "Ältere laden"}
        </button>
      )}
    </div>
  );
}

function DaySection(props: { day: HistoryDay; onUndo: (entry: Completion) => Promise<boolean> }) {
  const { day, entries } = props.day;
  const { today } = useApp();
  const id = useId();
  return (
    <section className="group" aria-labelledby={id}>
      <h2 className="group-head" id={id}>
        {pastDayHeading(day, today)}
      </h2>
      <ul className="history-day">
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} onUndo={props.onUndo} />
        ))}
      </ul>
    </section>
  );
}

function Entry(props: { entry: Completion; onUndo: (entry: Completion) => Promise<boolean> }) {
  const { entry } = props;
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const by = app.member(entry.memberId);

  const undo = async () => {
    setBusy(true);
    // Taken back, the entry stays until the list is read again; a second tap
    // would only be refused.
    if (!(await props.onUndo(entry))) setBusy(false);
  };

  return (
    <li className={`history-entry is-${entry.kind}`}>
      {by ? <Avatar member={by} /> : <span className="avatar avatar-m member-either" aria-hidden />}
      <span className="history-entry-text">
        <b>{entry.taskTitle}</b>
        <span>
          {completionLabel(entry.kind)}
          {by ? ` von ${by.name}` : ""}
          {entry.taskDeleted ? " · inzwischen gelöscht" : ""}
        </span>
      </span>
      {entry.undoable && (
        <button
          type="button"
          className="text-button"
          aria-label={`„${entry.taskTitle}“ rückgängig machen`}
          onClick={() => void undo()}
          disabled={busy}
        >
          Rückgängig
        </button>
      )}
    </li>
  );
}
