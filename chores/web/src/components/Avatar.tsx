// A person, wherever one appears: the member's initial in a circle of their
// colour. "Egal wer" (either member) gets a neutral two-person mark.
import { createContext, useContext } from "react";
import type { Member } from "../../../shared/api.ts";
import { initialOf } from "../format.ts";
import { Icon } from "./icons.tsx";

/**
 * The household's two members, so an avatar can tell them apart when both
 * names start with the same letter. Provided at the top of the app.
 */
export const MembersContext = createContext<readonly Member[]>([]);

export type AvatarSize = "s" | "m" | "l" | "xl";

const ICON_SIZE: Record<AvatarSize, number> = { s: 14, m: 17, l: 22, xl: 30 };

/** The class that gives an element a member's colours (styles/base.css), or the neutral ones. */
export function memberClass(member: Pick<Member, "position"> | null): string {
  return member ? `member-${member.position}` : "member-either";
}

export function Avatar(props: {
  /** Null is "Egal wer". */
  member: Pick<Member, "id" | "name" | "position"> | null;
  size?: AvatarSize;
  /** Read out and shown as a tooltip; leave it out where the name stands next to the avatar. */
  label?: string;
}) {
  const { member, size = "m", label } = props;
  const members = useContext(MembersContext);
  const other = member ? members.find((m) => m.id !== member.id) : undefined;
  return (
    <span
      className={`avatar avatar-${size} ${memberClass(member)}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
    >
      {member ? initialOf(member.name, other?.name) : <Icon name="either" size={ICON_SIZE[size]} />}
    </span>
  );
}
