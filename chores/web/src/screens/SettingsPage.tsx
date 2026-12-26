// The settings (SPEC "Screens" 7): who this device is, the members' names,
// the reminders with their time and phones, the rooms, and the version. The
// page only shows how things are; every change is made in a small sheet of its
// own with a button that saves it, so nothing is ever half changed.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Member, Phone, Room } from "../../../shared/api.ts";
import { api, message, type FieldErrors } from "../api.ts";
import { useApp } from "../AppContext.tsx";
import { Avatar } from "../components/Avatar.tsx";
import { ConfirmSheet } from "../components/Confirm.tsx";
import { Banner, TextField, TimeField } from "../components/fields.tsx";
import { Icon } from "../components/icons.tsx";
import { Sheet } from "../components/Sheet.tsx";
import { Subpage } from "../components/Subpage.tsx";
import { MAX_NAME, MAX_ROOM } from "../draft.ts";
import { countLabel, phoneLabel, possessive } from "../format.ts";
import type { Outcome } from "../store.ts";
import { MemberChoice } from "./MemberPicker.tsx";

/** The sheet that is open over the page. */
type Open =
  | { sheet: "name"; memberId: number }
  | { sheet: "time" }
  | { sheet: "phone"; memberId: number }
  | { sheet: "new-room" }
  | { sheet: "room"; roomId: number };

export function SettingsPage(props: {
  /** Back to the page underneath; also runs on Escape and the back button. */
  onClose: () => void;
}) {
  const app = useApp();
  const { state } = app;
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  return (
    <Subpage title="Einstellungen" onBack={props.onClose}>
      <Section title="Dieses Gerät">
        <MemberChoice members={state.members} activeId={app.me.id} onPick={app.chooseMember} />
      </Section>

      <Section title="Namen">
        <div className="menu-list">
          {state.members.map((member) => (
            <button
              key={member.id}
              type="button"
              className="menu-item settings-short"
              aria-label={`${member.name}: Namen ändern`}
              onClick={() => setOpen({ sheet: "name", memberId: member.id })}
            >
              <Avatar member={member} />
              <span className="menu-item-text">
                <b>{member.name}</b>
              </span>
              <Icon name="pencil" size={18} />
            </button>
          ))}
        </div>
      </Section>

      <Section
        title="Erinnerungen"
        intro="Ab der gewählten Uhrzeit steht auf dem Sperrbildschirm eine Karte mit allem, was fällig ist. Sie verschwindet, wenn alles erledigt ist oder du sie wegwischst. Solange etwas offen ist, kommt sie alle 3 Stunden wieder, aber nicht nach 21 Uhr."
      >
        {!state.homeAssistant && (
          <p className="settings-note">
            <Icon name="bell" size={20} />
            <span>
              Chores läuft gerade ohne Home Assistant und kann deshalb keine Erinnerungen
              verschicken. Alles andere funktioniert.
            </span>
          </p>
        )}
        <div className="menu-list">
          <button type="button" className="menu-item" onClick={() => setOpen({ sheet: "time" })}>
            <span className="menu-item-icon">
              <Icon name="postpone" size={22} />
            </span>
            <span className="menu-item-text">
              <b>Uhrzeit</b>
              <span>ab {state.settings.reminderTime} Uhr</span>
            </span>
            <Icon name="chevron" size={20} />
          </button>
          {state.members.map((member) => (
            <button
              key={member.id}
              type="button"
              className="menu-item"
              onClick={() => setOpen({ sheet: "phone", memberId: member.id })}
            >
              <Avatar member={member} size="l" />
              <span className="menu-item-text">
                <b>{possessive(member.name)} Handy</b>
                <PhoneStatus member={member} />
              </span>
              <Icon name="chevron" size={20} />
            </button>
          ))}
        </div>
      </Section>

      <Section title="Bereiche">
        <div className="menu-list">
          {state.rooms.map((room) => {
            const count = state.tasks.filter((task) => task.roomId === room.id).length;
            return (
              <button
                key={room.id}
                type="button"
                className="menu-item settings-short"
                onClick={() => setOpen({ sheet: "room", roomId: room.id })}
              >
                <span className="menu-item-text">
                  <b>{room.name}</b>
                </span>
                {count > 0 && (
                  <span className="settings-value">{countLabel(count, "Aufgabe", "Aufgaben")}</span>
                )}
                <Icon name="pencil" size={18} />
              </button>
            );
          })}
          <button
            type="button"
            className="menu-item settings-short settings-add"
            onClick={() => setOpen({ sheet: "new-room" })}
          >
            <Icon name="plus" size={20} stroke={2.4} />
            <span className="menu-item-text">
              <b>Neuer Bereich</b>
            </span>
          </button>
        </div>
      </Section>

      <p className="settings-version">Chores {state.version}</p>

      {open?.sheet === "name" && <NameSheet memberId={open.memberId} onClose={close} />}
      {open?.sheet === "time" && <TimeSheet onClose={close} />}
      {open?.sheet === "phone" && <PhoneSheet memberId={open.memberId} onClose={close} />}
      {open?.sheet === "new-room" && <NewRoomSheet onClose={close} />}
      {open?.sheet === "room" && <RoomSheet roomId={open.roomId} onClose={close} />}
    </Subpage>
  );
}

function Section(props: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <header>
        <h3>{props.title}</h3>
        {props.intro && <p className="quiet">{props.intro}</p>}
      </header>
      {props.children}
    </section>
  );
}

/** Where a member's reminders go, in a line. */
function PhoneStatus(props: { member: Member }) {
  const { notifyService, notifyBroken } = props.member;
  if (notifyService === null) return <span>noch nicht verknüpft</span>;
  if (notifyBroken) return <span className="settings-broken">Bitte neu verknüpfen</span>;
  return <span>{phoneLabel(notifyService)}</span>;
}

/** What a field of an EditSheet is handed. */
interface EditField {
  value: string;
  onChange: (value: string) => void;
  error?: string;
}

const selectAll = (input: HTMLInputElement | null) => input?.select();

/** One value with a button that saves it. What the server refuses stands at the field. */
function EditSheet(props: {
  title: string;
  initial: string;
  /** The word on the button; "Speichern" unless said otherwise. */
  submit?: string;
  save: (value: string) => Promise<Outcome>;
  /** Which of the server's field errors is this field's. */
  errorOf: (fields: FieldErrors) => string | undefined;
  /** After saving. */
  onSaved: (value: string) => void;
  onClose: () => void;
  field: (field: EditField) => ReactNode;
  /** Stands under the button. */
  children?: ReactNode;
}) {
  const [value, setValue] = useState(props.initial);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // Disabled while saving, the field lost the focus; a refused value goes on being typed.
  useEffect(() => {
    if (error) form.current?.querySelector("input")?.focus();
  }, [error]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const next = value.trim();
    if (next === props.initial && next !== "") {
      props.onClose();
      return;
    }
    setBusy(true);
    const outcome = await props.save(next);
    setBusy(false);
    if (outcome.ok) {
      props.onClose();
      props.onSaved(next);
    } else {
      // Without a field the failure was said in a toast.
      setError(props.errorOf(outcome.fields));
    }
  };

  return (
    <Sheet title={props.title} onClose={props.onClose}>
      <form className="settings-form" ref={form} onSubmit={(event) => void submit(event)} noValidate>
        <fieldset className="fields" disabled={busy}>
          {props.field({
            value,
            onChange: (next) => {
              setValue(next);
              setError(undefined);
            },
            error,
          })}
        </fieldset>
        <button type="submit" className="button button-primary button-large" disabled={busy}>
          {props.submit ?? "Speichern"}
        </button>
        {props.children}
      </form>
    </Sheet>
  );
}

function NameSheet(props: { memberId: number; onClose: () => void }) {
  const app = useApp();
  const member = app.member(props.memberId)!;
  return (
    <EditSheet
      title="Namen ändern"
      initial={member.name}
      save={(name) => app.actions.updateMember(member.id, { name })}
      errorOf={(fields) => fields.name}
      onSaved={(name) => app.notify(`Gespeichert: ${name}`)}
      onClose={props.onClose}
      field={(field) => (
        <TextField
          label="Name"
          {...field}
          maxLength={MAX_NAME}
          autoFocus
          autoCapitalize="words"
          enterKeyHint="done"
          inputRef={selectAll}
          lead={<Avatar member={{ ...member, name: field.value.trim() || "?" }} />}
        />
      )}
    />
  );
}

function TimeSheet(props: { onClose: () => void }) {
  const app = useApp();
  return (
    <EditSheet
      title="Uhrzeit der Erinnerung"
      initial={app.state.settings.reminderTime}
      save={(reminderTime) => app.actions.saveSettings({ reminderTime })}
      errorOf={(fields) => fields.reminderTime}
      onSaved={(time) => app.notify(`Erinnerungen kommen ab ${time} Uhr`)}
      onClose={props.onClose}
      field={(field) => (
        <TimeField label="Jeden Tag ab" hint="Gilt für beide Handys." {...field} />
      )}
    />
  );
}

/** A room's name, new or changed. */
function RoomField(props: EditField) {
  return (
    <TextField label="Name" {...props} maxLength={MAX_ROOM} autoFocus enterKeyHint="done" inputRef={selectAll} />
  );
}

function NewRoomSheet(props: { onClose: () => void }) {
  const app = useApp();
  return (
    <EditSheet
      title="Neuer Bereich"
      initial=""
      submit="Anlegen"
      save={(name) => app.actions.createRoom(name)}
      errorOf={(fields) => fields.name}
      onSaved={(name) => app.notify(`Angelegt: ${name}`)}
      onClose={props.onClose}
      field={(field) => <RoomField {...field} />}
    />
  );
}

/** Closes a sheet whose subject is gone: the other phone deleted it meanwhile. */
function useCloseWhen(gone: boolean, onClose: () => void): void {
  useEffect(() => {
    if (gone) onClose();
    // Only the moment it goes counts.
  }, [gone]);
}

function RoomSheet(props: { roomId: number; onClose: () => void }) {
  const app = useApp();
  const room: Room | null = app.room(props.roomId);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useCloseWhen(room === null, props.onClose);
  if (!room) return null;

  if (asking) {
    const count = app.state.tasks.filter((task) => task.roomId === room.id).length;
    return (
      <ConfirmSheet
        title="Bereich löschen?"
        confirm="Löschen"
        danger
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          const outcome = await app.actions.deleteRoom(room.id);
          setBusy(false);
          if (outcome.ok) app.notify(`Gelöscht: ${room.name}`);
        }}
        onCancel={() => setAsking(false)}
      >
        {count === 0
          ? `In „${room.name}“ ist keine offene Aufgabe.`
          : count === 1
            ? `Eine Aufgabe in „${room.name}“ bleibt erhalten, steht danach aber ohne Bereich da.`
            : `${count} Aufgaben in „${room.name}“ bleiben erhalten, stehen danach aber ohne Bereich da.`}
      </ConfirmSheet>
    );
  }

  return (
    <EditSheet
      title="Bereich bearbeiten"
      initial={room.name}
      save={(name) => app.actions.renameRoom(room.id, name)}
      errorOf={(fields) => fields.name}
      onSaved={(name) => app.notify(`Gespeichert: ${name}`)}
      onClose={props.onClose}
      field={(field) => <RoomField {...field} />}
    >
      <button type="button" className="button button-quiet is-danger" onClick={() => setAsking(true)}>
        <Icon name="trash" size={18} />
        Bereich löschen
      </button>
    </EditSheet>
  );
}

/** Links a member's phone: pick one, try it out, or let it go. */
function PhoneSheet(props: { memberId: number; onClose: () => void }) {
  const app = useApp();
  const { homeAssistant, members } = app.state;
  const member = app.member(props.memberId)!;
  const { notifyService: linked, notifyBroken: broken } = member;
  const [phones, setPhones] = useState<Phone[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Counts the tries to read the list. */
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState<"link" | "test" | null>(null);

  useEffect(() => {
    if (!homeAssistant) return;
    let stale = false;
    setError(null);
    api.phones().then(
      (list) => !stale && setPhones(list),
      (err: unknown) => !stale && setError(message(err)),
    );
    return () => {
      stale = true;
    };
  }, [homeAssistant, tries]);

  const link = async (phone: Phone) => {
    setBusy("link");
    const outcome = await app.actions.updateMember(member.id, { notifyService: phone.service });
    setBusy(null);
    if (outcome.ok) {
      app.notify(`Verknüpft: ${phone.label}`, { detail: "Mit „Test senden“ siehst du, ob es klappt." });
    }
  };

  const unlink = async () => {
    setBusy("link");
    const outcome = await app.actions.updateMember(member.id, { notifyService: null });
    setBusy(null);
    if (outcome.ok) app.notify(`${member.name} bekommt keine Erinnerungen mehr`);
  };

  const test = async () => {
    setBusy("test");
    const outcome = await app.actions.testNotification(member.id);
    setBusy(null);
    // The phone is back after all, and the server has noticed.
    if (outcome.ok && broken) void app.actions.refresh();
  };

  // A linked phone Home Assistant doesn't list stays visible, or the sheet
  // would look as if nothing was linked.
  const missing = phones !== null && linked !== null && !phones.some((phone) => phone.service === linked);

  return (
    <Sheet
      title={`${possessive(member.name)} Handy`}
      subtitle={linked && !broken ? "Hierhin gehen die Erinnerungen." : "Wohin sollen die Erinnerungen gehen?"}
      onClose={props.onClose}
    >
      {broken && linked && (
        <Banner>
          Home Assistant kennt „{phoneLabel(linked)}“ nicht mehr, deshalb kommen dort keine
          Erinnerungen an. Wähle das Handy neu aus.
        </Banner>
      )}

      {!homeAssistant ? (
        <p className="settings-text">
          Handys lassen sich nur verknüpfen, wenn Chores in Home Assistant läuft.
          {linked && ` Verknüpft ist „${phoneLabel(linked)}“.`}
        </p>
      ) : error !== null ? (
        <div className="settings-text" role="alert">
          <p>Die Liste der Handys lässt sich gerade nicht laden. {error}</p>
          {linked && !broken && <p>Verknüpft ist „{phoneLabel(linked)}“.</p>}
          <button type="button" className="button" onClick={() => setTries(tries + 1)}>
            Nochmal versuchen
          </button>
        </div>
      ) : phones === null ? (
        <p className="settings-text" role="status">
          Handys werden gesucht …
        </p>
      ) : phones.length === 0 ? (
        <div className="settings-text">
          <p>
            Home Assistant kennt noch kein Handy. Installiere die Home-Assistant-App auf dem Handy,
            melde dich dort an und erlaube Benachrichtigungen.
          </p>
          <button type="button" className="button" onClick={() => setTries(tries + 1)}>
            Nochmal suchen
          </button>
        </div>
      ) : (
        <div className="menu-list" role="group" aria-label="Handy auswählen">
          {phones.map((phone) => {
            const active = phone.service === linked && !broken;
            const sharedWith = members.find((m) => m.id !== member.id && m.notifyService === phone.service);
            return (
              <button
                key={phone.service}
                type="button"
                aria-pressed={active}
                className={`menu-item member-${member.position} ${active ? "is-on" : ""}`}
                disabled={busy !== null}
                onClick={() => !active && void link(phone)}
              >
                <span className="menu-item-icon">
                  <Icon name="phone" size={20} />
                </span>
                <span className="menu-item-text">
                  <b>{phone.label}</b>
                  {sharedWith && <span>bekommt schon {possessive(sharedWith.name)} Erinnerungen</span>}
                </span>
                {active && <Icon name="check" size={22} stroke={2.6} />}
              </button>
            );
          })}
        </div>
      )}

      {missing && !broken && (
        <p className="settings-text">
          Verknüpft ist „{phoneLabel(linked)}“, aber Home Assistant führt es gerade nicht auf.
        </p>
      )}

      {linked && (
        <div className="settings-form">
          {homeAssistant && (
            <button
              type="button"
              className={`button button-large ${broken ? "" : "button-primary"}`}
              disabled={busy !== null}
              onClick={() => void test()}
            >
              <Icon name="bell" size={20} />
              {busy === "test" ? "Wird gesendet …" : "Test senden"}
            </button>
          )}
          <button
            type="button"
            className="button button-quiet is-danger"
            disabled={busy !== null}
            onClick={() => void unlink()}
          >
            Verknüpfung lösen
          </button>
        </div>
      )}
    </Sheet>
  );
}
