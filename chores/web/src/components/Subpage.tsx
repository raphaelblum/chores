// A page that covers the whole app, navigation included: the task editor, the
// settings. To the keyboard and the back button it is a dialog, and its bar
// says how to get out.
import { useRef, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { useLayer } from "../layers.ts";
import { Icon } from "./icons.tsx";
import { keepFocusInside, useFocusInside } from "./Sheet.tsx";

export function Subpage(props: {
  title: string;
  /**
   * What leaving is called: "Zurück" where nothing is lost (the default, shown
   * as an arrow), or a word such as "Abbrechen" where something typed is.
   */
  back?: string;
  onBack: () => void;
  /** The other end of the bar. */
  action?: ReactNode;
  /** Stays at the lower edge, in reach of the thumb: the page's main action. */
  foot?: ReactNode;
  /** The scrolling part, for a page that wants to scroll it itself. */
  body?: Ref<HTMLDivElement>;
  className?: string;
  children: ReactNode;
}) {
  const { title, back, onBack, action, foot, body, className = "", children } = props;
  const page = useRef<HTMLDivElement>(null);
  const top = useLayer(onBack);
  useFocusInside(page);

  return createPortal(
    <div
      className={`layer subpage ${className}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      ref={page}
      inert={!top}
      onKeyDown={(event) => keepFocusInside(event, page.current)}
    >
      <header className="subpage-bar">
        {back ? (
          <button type="button" className="text-button" onClick={onBack}>
            {back}
          </button>
        ) : (
          <button type="button" className="icon-button" aria-label="Zurück" onClick={onBack}>
            <Icon name="back" size={24} />
          </button>
        )}
        <h2 className="subpage-title">{title}</h2>
        <div className="subpage-action">{action}</div>
      </header>
      <div className="subpage-body" ref={body}>
        <div className="subpage-column">{children}</div>
      </div>
      {foot && (
        <footer className="subpage-foot">
          <div className="subpage-column">{foot}</div>
        </footer>
      )}
    </div>,
    document.body,
  );
}
