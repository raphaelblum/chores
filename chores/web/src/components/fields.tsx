// The parts every form is made of: a labelled field with its hint and its
// error, choices as chips or as a segmented control, a switch, a check row.
// All of them are real inputs with real labels.
import { useId, type ReactNode, type Ref } from "react";

/** The hint and the error under a control; the error wins and is read out. */
function Below(props: { id: string; hint?: ReactNode; error?: string }) {
  if (props.error) {
    return (
      <p className="field-error" id={props.id} role="alert">
        {props.error}
      </p>
    );
  }
  if (props.hint) {
    return (
      <p className="field-hint" id={props.id}>
        {props.hint}
      </p>
    );
  }
  return null;
}

/** A single-line text field with its label. */
export function TextField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: string;
  maxLength?: number;
  autoFocus?: boolean;
  autoCapitalize?: "sentences" | "words" | "off";
  enterKeyHint?: "done" | "next" | "go";
  inputRef?: Ref<HTMLInputElement>;
  /** Stands in front of the input, inside the field: an avatar, an icon. */
  lead?: ReactNode;
}) {
  const id = useId();
  const below = `${id}-below`;
  return (
    <div className={`field ${props.error ? "has-error" : ""}`}>
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      <div className="field-box">
        {props.lead}
        <input
          id={id}
          ref={props.inputRef}
          className="field-input"
          type="text"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          maxLength={props.maxLength}
          autoFocus={props.autoFocus}
          autoCapitalize={props.autoCapitalize ?? "sentences"}
          autoComplete="off"
          enterKeyHint={props.enterKeyHint}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={props.error || props.hint ? below : undefined}
        />
      </div>
      <Below id={below} hint={props.hint} error={props.error} />
    </div>
  );
}

/** A text field of several lines that grows with what is typed. */
export function TextArea(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: string;
  maxLength?: number;
  rows?: number;
}) {
  const id = useId();
  const below = `${id}-below`;
  return (
    <div className={`field ${props.error ? "has-error" : ""}`}>
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      <textarea
        id={id}
        className="field-input field-area"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        maxLength={props.maxLength}
        rows={props.rows ?? 3}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error || props.hint ? below : undefined}
      />
      <Below id={below} hint={props.hint} error={props.error} />
    </div>
  );
}

/** A day, picked with the device's own date picker. An empty value is "no date". */
export function DateField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  hint?: ReactNode;
  error?: string;
  /** Quick choices that stand next to the label's field, such as "Heute". */
  children?: ReactNode;
}) {
  const id = useId();
  const below = `${id}-below`;
  return (
    <div className={`field ${props.error ? "has-error" : ""}`}>
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      {props.children && <div className="chips">{props.children}</div>}
      <input
        id={id}
        className="field-input field-date"
        type="date"
        value={props.value}
        min={props.min}
        max={props.max}
        onChange={(event) => props.onChange(event.target.value)}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error || props.hint ? below : undefined}
      />
      <Below id={below} hint={props.hint} error={props.error} />
    </div>
  );
}

/** A time of day, `HH:MM`, picked with the device's own clock. */
export function TimeField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: string;
}) {
  const id = useId();
  const below = `${id}-below`;
  return (
    <div className={`field ${props.error ? "has-error" : ""}`}>
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      <input
        id={id}
        className="field-input field-date"
        type="time"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error || props.hint ? below : undefined}
      />
      <Below id={below} hint={props.hint} error={props.error} />
    </div>
  );
}

export interface Option<T> {
  value: T;
  label: ReactNode;
  /** A sentence under the label; only the "cards" look shows it. */
  detail?: ReactNode;
}

/**
 * One of several, as radio buttons in disguise. `look` decides the disguise:
 * chips that wrap, a segmented control that fills the row, or cards with an
 * explanation each.
 */
export function Choice<T extends string | number | null>(props: {
  /** Names the group; hidden with `hideLabel`, but still read out. */
  label: string;
  hideLabel?: boolean;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  look?: "chips" | "segmented" | "cards";
  hint?: ReactNode;
  error?: string;
  /** Stands after the options, inside the group: a button that adds one. */
  children?: ReactNode;
}) {
  const { label, hideLabel = false, options, value, onChange, look = "chips" } = props;
  const name = useId();
  const below = `${name}-below`;
  return (
    <fieldset
      className={`field ${props.error ? "has-error" : ""}`}
      aria-describedby={props.error || props.hint ? below : undefined}
    >
      <legend className={hideLabel ? "visually-hidden" : "field-label"}>{label}</legend>
      <div className={look}>
        {options.map((option, index) => (
          <label key={index} className={look === "cards" ? "card-option" : look === "segmented" ? "segment" : "chip"}>
            <input
              type="radio"
              className="visually-hidden"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {look === "cards" ? (
              <>
                <span className="card-option-mark" aria-hidden />
                <span className="card-option-text">
                  <b>{option.label}</b>
                  {option.detail && <span>{option.detail}</span>}
                </span>
              </>
            ) : (
              <span className="chip-label">{option.label}</span>
            )}
          </label>
        ))}
        {props.children}
      </div>
      <Below id={below} hint={props.hint} error={props.error} />
    </fieldset>
  );
}

/** On or off, with what it switches spelled out. */
export function Switch(props: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="switch-row">
      <label className="switch-text" htmlFor={id}>
        <b>{props.label}</b>
        {props.hint && <span id={hintId}>{props.hint}</span>}
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.checked)}
        aria-describedby={props.hint ? hintId : undefined}
      />
    </div>
  );
}

/** A checkbox with its label, as a row of its own. */
export function CheckRow(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="check-row">
      <input
        type="checkbox"
        className="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      <span>{props.children}</span>
    </label>
  );
}

/**
 * A chip that is a button, not a choice. With `pressed` it is a quick choice
 * that mirrors a field's value ("Heute"); without, it adds something
 * ("+ Neuer Bereich") and is drawn with a dashed outline.
 */
export function ChipButton(props: {
  onClick: () => void;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`chip chip-button ${props.pressed ? "is-on" : ""} ${props.pressed === undefined ? "chip-add" : ""}`}
      aria-pressed={props.pressed}
      onClick={props.onClick}
    >
      <span className="chip-label">{props.children}</span>
    </button>
  );
}

/** What went wrong with the whole form, read out as soon as it appears. */
export function Banner(props: { children: ReactNode }) {
  return (
    <div className="banner" role="alert">
      {props.children}
    </div>
  );
}
