// "Wer bist du?" There is no login: each device picks the member it acts as
// and remembers the choice. Shown as a whole screen while the device has no
// valid choice; afterwards the header's avatar opens the same choice as a menu.
import type { Member } from "../../../shared/api.ts";
import { Avatar, memberClass } from "../components/Avatar.tsx";
import { BrandMark } from "../components/BrandMark.tsx";
import { Icon } from "../components/icons.tsx";
import { Sheet } from "../components/Sheet.tsx";

export function MemberPicker(props: { members: readonly Member[]; onPick: (id: number) => void }) {
  return (
    <main className="entry">
      <div className="entry-card">
        <BrandMark />
        <h1>Wer bist du?</h1>
        <p className="entry-lead">
          Dieses Gerät merkt sich deine Wahl. Was du abhakst, steht dann unter deinem Namen im
          Verlauf.
        </p>
        <div className="member-picks">
          {props.members.map((member) => (
            <button
              key={member.id}
              type="button"
              className={`member-pick ${memberClass(member)}`}
              onClick={() => props.onPick(member.id)}
            >
              <Avatar member={member} size="xl" />
              <b>{member.name}</b>
            </button>
          ))}
        </div>
        <p className="entry-note">Du kannst jederzeit wechseln: oben rechts auf deinen Kreis tippen.</p>
      </div>
    </main>
  );
}

/** The two members as a list, with the one this device acts as marked. */
export function MemberChoice(props: {
  members: readonly Member[];
  activeId: number;
  onPick: (id: number) => void;
}) {
  return (
    <div className="menu-list" role="group" aria-label="Wer bist du?">
      {props.members.map((member) => {
        const active = member.id === props.activeId;
        return (
          <button
            key={member.id}
            type="button"
            aria-pressed={active}
            className={`menu-item ${memberClass(member)} ${active ? "is-on" : ""}`}
            onClick={() => props.onPick(member.id)}
          >
            <Avatar member={member} size="l" />
            <span className="menu-item-text">
              <b>{member.name}</b>
              {active && <span>Das bist du auf diesem Gerät</span>}
            </span>
            {active && <Icon name="check" size={22} stroke={2.6} />}
          </button>
        );
      })}
    </div>
  );
}

/** The header avatar's menu: switch the active member, or go to the settings. */
export function MemberMenu(props: {
  members: readonly Member[];
  activeId: number;
  onPick: (id: number) => void;
  onSettings: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Wer bist du?" onClose={props.onClose} className="member-menu">
      <MemberChoice members={props.members} activeId={props.activeId} onPick={props.onPick} />
      <button type="button" className="menu-item menu-item-plain" onClick={props.onSettings}>
        <span className="menu-item-icon">
          <Icon name="settings" size={22} />
        </span>
        <span className="menu-item-text">
          <b>Einstellungen</b>
          <span>Namen, Erinnerungen, Bereiche</span>
        </span>
        <Icon name="chevron" size={20} />
      </button>
    </Sheet>
  );
}
