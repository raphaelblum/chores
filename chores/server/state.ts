// Everything the page shows outside the history, in one answer: every write
// returns it, so a phone is never a request behind its own change.
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import type { Settings, State } from "../shared/api.ts";
import type { Clock } from "./clock.ts";
import { readSetting, writeSetting } from "./db.ts";
import type { HomeAssistant } from "./homeassistant.ts";
import { listMembers } from "./members.ts";
import { listRooms } from "./rooms.ts";
import { listTasks } from "./tasks.ts";
import { refuseInvalid } from "./validation.ts";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Read once: a new version always comes with a restart. */
const version = readVersion();

export function readState(
  db: DatabaseSync,
  ha: Pick<HomeAssistant, "available">,
  clock: Clock,
): State {
  return {
    today: clock.today(),
    members: listMembers(db),
    rooms: listRooms(db),
    tasks: listTasks(db),
    settings: { reminderTime: readSetting(db, "reminder_time") ?? "08:00" },
    homeAssistant: ha.available,
    version,
  };
}

export function updateSettings(db: DatabaseSync, input: Settings): void {
  const time: unknown = input.reminderTime;
  if (typeof time !== "string" || !TIME.test(time)) {
    return refuseInvalid({ reminderTime: "Bitte eine Uhrzeit wählen." });
  }
  writeSetting(db, "reminder_time", time);
}

/** The version Home Assistant shows for the add-on. One line, so no YAML parser. */
function readVersion(): string {
  try {
    const config = readFileSync(new URL("../config.yaml", import.meta.url), "utf8");
    return /^version:\s*["']?([^"'\s#]+)/m.exec(config)?.[1] ?? "dev";
  } catch {
    return "dev";
  }
}
