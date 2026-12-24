import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fixedClock } from "./clock.ts";
import { openDb } from "./db.ts";
import { refusal } from "./fixtures.ts";
import { readState, updateSettings } from "./state.ts";

test("a new household starts empty, on its own calendar day", () => {
  // Still the 10th in UTC, already the 11th in Vienna.
  const clock = fixedClock("2027-05-10T22:30:00Z", "Europe/Vienna");
  const { rooms, version, ...rest } = readState(openDb(":memory:"), { available: false }, clock);
  assert.deepEqual(rest, {
    today: "2027-05-11",
    members: [],
    tasks: [],
    settings: { reminderTime: "08:00" },
    homeAssistant: false,
  });
  assert.equal(rooms.length, 6);
  const config = readFileSync(new URL("../config.yaml", import.meta.url), "utf8");
  assert.ok(config.includes(`version: "${version}"`));
});

test("the reminder time is a time of day", () => {
  const db = openDb(":memory:");
  const clock = fixedClock("2027-05-10T08:00:00Z");
  updateSettings(db, { reminderTime: "23:59" });
  for (const reminderTime of ["24:00", "8:00", "08:60", "", null, "08:00\n"]) {
    const refused = refusal(() => updateSettings(db, { reminderTime } as never));
    assert.equal(refused.status, 422);
    assert.ok(refused.fields?.reminderTime);
  }
  assert.equal(readState(db, { available: true }, clock).settings.reminderTime, "23:59");
});
