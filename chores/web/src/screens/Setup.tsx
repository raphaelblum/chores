// The very first start: "Wer wohnt hier?" A household has exactly two members,
// so the screen asks for two names and nothing else (SPEC "Members").
import { useRef, useState, type FormEvent } from "react";
import type { State } from "../../../shared/api.ts";
import { Avatar } from "../components/Avatar.tsx";
import { Banner, TextField } from "../components/fields.tsx";
import { MAX_NAME } from "../draft.ts";
import type { Outcome } from "../store.ts";

export function Setup(props: { onSetup: (names: [string, string]) => Promise<Outcome<State>> }) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const secondField = useRef<HTMLInputElement>(null);

  const names: [string, string] = [first.trim(), second.trim()];
  const same = names[0] !== "" && names[0].toLowerCase() === names[1].toLowerCase();
  const problems = {
    first: names[0] === "" ? "Wie heißt du?" : undefined,
    second:
      names[1] === ""
        ? "Wer wohnt noch hier?"
        : same
          ? "Die beiden Namen müssen verschieden sein."
          : undefined,
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setChecked(true);
    setRefused(null);
    // Enter on the first name ("Weiter" on the phone's keyboard) ends up here
    // as well: the cursor goes on to what is still missing.
    if (problems.first) return firstField.current?.focus();
    if (problems.second) return secondField.current?.focus();
    if (busy) return;
    setBusy(true);
    const outcome = await props.onSetup(names);
    setBusy(false);
    // A 422 names the field; everything else was shown as a toast already.
    if (!outcome.ok) setRefused(outcome.fields.names ?? null);
  };

  return (
    <main className="entry">
      <form className="entry-card" onSubmit={submit} noValidate>
        <BrandMark />
        <h1>Wer wohnt hier?</h1>
        <p className="entry-lead">
          Chores merkt sich, was bei euch zu tun ist, und erinnert euch daran. Dafür braucht es nur
          eure zwei Namen.
        </p>
        {refused && <Banner>{refused}</Banner>}
        <fieldset className="fields" disabled={busy}>
          <TextField
            label="Dein Name"
            value={first}
            onChange={setFirst}
            inputRef={firstField}
            maxLength={MAX_NAME}
            autoFocus
            autoCapitalize="words"
            enterKeyHint="next"
            error={checked ? problems.first : undefined}
            lead={<Avatar member={{ id: 0, name: names[0] || "?", position: 0 }} size="m" />}
          />
          <TextField
            label="Und wer noch?"
            value={second}
            onChange={setSecond}
            inputRef={secondField}
            maxLength={MAX_NAME}
            autoCapitalize="words"
            enterKeyHint="go"
            error={checked ? problems.second : undefined}
            lead={<Avatar member={{ id: -1, name: names[1] || "?", position: 1 }} size="m" />}
          />
        </fieldset>
        <button type="submit" className="button button-primary button-large" disabled={busy}>
          Los geht’s
        </button>
        <p className="entry-note">Die Namen könnt ihr später in den Einstellungen ändern.</p>
      </form>
    </main>
  );
}

/** The app's mark: a ticked circle, drawn like the tick of a task row. */
export function BrandMark() {
  return (
    <div className="brand" aria-hidden>
      <svg viewBox="0 0 48 48" width="48" height="48" fill="none">
        <circle cx="24" cy="24" r="21" fill="currentColor" />
        <path
          d="m14.5 24.5 6.5 6.5 12.5-13"
          stroke="var(--bg)"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>Chores</span>
    </div>
  );
}
