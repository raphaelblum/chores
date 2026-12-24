// What time it is, and where. Everything that asks for "today" or "now" asks
// here, so the tests can set the clock and the household's time zone is
// applied in one place.
import { dayIn, timeIn, type IsoDate } from "../shared/dates.ts";

export interface Clock {
  /**
   * The household's time zone (`Europe/Vienna`). Undefined means the zone of
   * the process, which inside Home Assistant is the `TZ` the Supervisor sets.
   */
  timeZone: string | undefined;
  now(): Date;
  /** Today's calendar day in the household's time zone. */
  today(): IsoDate;
  /** The time of day in the household's time zone, `HH:MM`. */
  time(): string;
}

function clockFrom(now: () => Date, timeZone: string | undefined): Clock {
  return {
    timeZone,
    now,
    today() {
      return dayIn(now(), this.timeZone);
    },
    time() {
      return timeIn(now(), this.timeZone);
    },
  };
}

/** The real clock. */
export function systemClock(timeZone?: string): Clock {
  return clockFrom(() => new Date(), timeZone);
}

/** A clock that stands still until it is set, for tests. */
export interface FixedClock extends Clock {
  /** Sets the clock to an instant: `2027-05-10T08:00:00Z`. */
  set(instant: string): void;
}

export function fixedClock(instant: string, timeZone = "UTC"): FixedClock {
  let at = new Date(instant);
  return Object.assign(clockFrom(() => new Date(at), timeZone), {
    set(next: string) {
      at = new Date(next);
    },
  });
}
