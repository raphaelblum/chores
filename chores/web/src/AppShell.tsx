// The navigation shell: a header with the page's title and the active member's
// avatar, the page of the active tab, and the tab bar at the lower edge. What
// a tab shows is the caller's business.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { Member } from "../../shared/api.ts";
import { Avatar } from "./components/Avatar.tsx";
import { Icon } from "./components/icons.tsx";
import { useLayersOpen } from "./layers.ts";

export const TABS = ["due", "all", "history"] as const;
export type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = { due: "Fällig", all: "Alle", history: "Verlauf" };
const TITLES: Record<Tab, string> = { due: "Fällig", all: "Alle Aufgaben", history: "Verlauf" };

export function AppShell(props: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** The active member, whose avatar the header shows. */
  me: Member;
  /** A tap on the avatar: switch the member, or go to the settings. */
  onAvatar: () => void;
  /** A quiet line above the title, such as today's date. */
  overline?: string;
  /** The last background read failed. */
  offline: boolean;
  /** The page of the active tab. */
  children: ReactNode;
}) {
  const { tab, onTab, me, children } = props;
  const content = useRef<HTMLElement>(null);
  // Under a sheet the page is still there but out of reach, for the Tab key
  // as well as for the thumb.
  const covered = useLayersOpen();

  // All tabs share one scroll box, so without this a long list leaves the
  // next tab half way down.
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0);
  }, [tab]);

  return (
    <div className="shell" inert={covered}>
      <header className="shell-head">
        <div className="shell-heading">
          {props.overline && <p className="shell-overline">{props.overline}</p>}
          <h1>{TITLES[tab]}</h1>
        </div>
        <button
          type="button"
          className="avatar-button"
          aria-label={`Du bist ${me.name}. Wechseln oder Einstellungen öffnen`}
          onClick={props.onAvatar}
        >
          <Avatar member={me} size="l" />
        </button>
      </header>

      {props.offline && (
        <p className="shell-offline" role="status">
          Keine Verbindung zum Server. Was du siehst, ist vielleicht nicht mehr aktuell.
        </p>
      )}

      <main className="shell-content" ref={content}>
        {children}
      </main>

      <nav className="shell-tabs" aria-label="Navigation">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            className={`shell-tab ${tab === key ? "is-on" : ""}`}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => (tab === key ? content.current?.scrollTo({ top: 0, behavior: "smooth" }) : onTab(key))}
          >
            <span className="shell-tab-icon">
              <Icon name={key} size={23} />
            </span>
            {TAB_LABELS[key]}
          </button>
        ))}
      </nav>
    </div>
  );
}
