// The navigation shell: the page's title, the page of the active tab, and the
// way to the other tabs. On a phone that is a tab bar at the lower edge, with
// the active member's avatar next to the title; a wider window has a bar at
// the top that carries the tabs, the "+" and the avatar (layout.ts). What a
// tab shows is the caller's business.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Member } from "../../shared/api.ts";
import { Avatar } from "./components/Avatar.tsx";
import { BrandMark } from "./components/BrandMark.tsx";
import { Icon } from "./components/icons.tsx";
import { useLayersOpen } from "./layers.ts";
import { useColumns, useWide } from "./layout.ts";

export const TABS = ["due", "all", "history"] as const;
export type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = { due: "Fällig", all: "Alle", history: "Verlauf" };
const TITLES: Record<Tab, string> = { due: "Fällig", all: "Alle Aufgaben", history: "Verlauf" };

/**
 * Keeps the top bar in one line: where it is too narrow for everything, its
 * words give way in turn (the member's name, the app's, those of "Neue
 * Aufgabe") until what is left fits. How wide the words are depends on the
 * name and on the size of the device's type, so the bar is measured rather
 * than given a width to switch at. The steps are in styles/shell.css.
 */
function useBarFit(...measureAgain: unknown[]) {
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = bar.current;
    if (!box) return;
    const fits = () => {
      const edge = box.getBoundingClientRect().right - parseFloat(getComputedStyle(box).paddingRight);
      return (box.lastElementChild?.getBoundingClientRect().right ?? 0) <= edge + 0.5;
    };
    const fit = () => {
      for (const step of ["all", "no-name", "no-brand", "icons"]) {
        box.dataset.fit = step;
        if (fits()) break;
      }
    };
    fit();
    // Measured again when the bar's width changes, and when its parts do: the
    // typeface arrives after the first measure and is wider than its stand-in.
    const observer = new ResizeObserver(fit);
    for (const part of [box, ...box.children]) observer.observe(part);
    return () => observer.disconnect();
  }, measureAgain);
  return bar;
}

/** Where a page's tools stand in a wide window: next to its title. */
const ToolsContext = createContext<HTMLElement | null>(null);

/**
 * What a page is worked with (its filter, its search field), put next to the
 * page's title. Only a wide window has that place; on a phone this renders
 * nothing and the page shows its tools in its own column.
 */
export function PageTools(props: { children: ReactNode }) {
  const place = useContext(ToolsContext);
  return place && createPortal(props.children, place);
}

export function AppShell(props: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** The active member, whose avatar the shell shows. */
  me: Member;
  /** A tap on the avatar: switch the member, or go to the settings. */
  onAvatar: () => void;
  /** The top bar's "Neue Aufgabe". */
  onAdd: () => void;
  /** A quiet line above the title, such as today's date. */
  overline?: string;
  /** The last background read failed. */
  offline: boolean;
  /** The page of the active tab. */
  children: ReactNode;
}) {
  const { tab, onTab, me, children } = props;
  const wide = useWide();
  const columns = useColumns();
  // What scrolls: the page alone on a phone, the page with its title in a wide window.
  const main = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const bar = useBarFit(wide, me.name);
  // Under a sheet the page is still there but out of reach, for the Tab key
  // as well as for the thumb.
  const covered = useLayersOpen();

  const toTop = (behavior?: ScrollBehavior) => {
    main.current?.scrollTo({ top: 0, behavior });
    content.current?.scrollTo({ top: 0, behavior });
  };

  // All tabs share one scroll box, so without this a long list leaves the
  // next tab half way down.
  useLayoutEffect(() => toTop(), [tab]);

  // A wide window usually comes with a keyboard, and its keys (Page Down, the
  // space bar) scroll whatever holds the focus. The bar's buttons are outside
  // the scroll box, so the page takes the focus itself: at the start, and
  // from the tab that was just chosen.
  useEffect(() => {
    if (wide) main.current?.focus({ preventScroll: true });
  }, [wide, tab]);

  const tabs = TABS.map((key) => (
    <button
      key={key}
      type="button"
      className={`shell-tab ${tab === key ? "is-on" : ""}`}
      aria-current={tab === key ? "page" : undefined}
      onClick={() => (tab === key ? toTop("smooth") : onTab(key))}
    >
      <span className="shell-tab-icon">
        <Icon name={key} size={wide ? 20 : 23} />
      </span>
      {TAB_LABELS[key]}
    </button>
  ));

  const avatar = (
    <button
      type="button"
      className="avatar-button"
      aria-label={`Du bist ${me.name}. Wechseln oder Einstellungen öffnen`}
      onClick={props.onAvatar}
    >
      <Avatar member={me} size="l" />
      {wide && <span className="avatar-button-name">{me.name}</span>}
    </button>
  );

  return (
    <div className={`shell ${wide ? "is-wide" : ""} ${wide && columns === 2 ? "has-columns" : ""}`} inert={covered}>
      {wide && (
        <header className="shell-bar">
          <div className="shell-bar-inner" ref={bar}>
            <BrandMark />
            <nav className="shell-nav" aria-label="Navigation">
              {tabs}
            </nav>
            <button
              type="button"
              className="button button-primary shell-add"
              aria-label="Neue Aufgabe"
              onClick={props.onAdd}
            >
              <Icon name="plus" size={20} stroke={2.4} />
              <span>Neue Aufgabe</span>
            </button>
            {avatar}
          </div>
        </header>
      )}

      <main className="shell-main" ref={main} tabIndex={-1}>
        <div className="shell-head">
          <div className="shell-heading">
            {props.overline && <p className="shell-overline">{props.overline}</p>}
            <h1>{TITLES[tab]}</h1>
          </div>
          {wide ? <div className="shell-tools" ref={setTools} /> : avatar}
        </div>

        {props.offline && (
          <p className="shell-offline" role="status">
            Keine Verbindung zum Server. Was du siehst, ist vielleicht nicht mehr aktuell.
          </p>
        )}

        <div className="shell-content" ref={content}>
          <ToolsContext value={wide ? tools : null}>{children}</ToolsContext>
        </div>
      </main>

      {!wide && (
        <nav className="shell-tabs" aria-label="Navigation">
          {tabs}
        </nav>
      )}
    </div>
  );
}
