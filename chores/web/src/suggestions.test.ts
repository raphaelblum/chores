import { strict as assert } from "node:assert";
import { test } from "node:test";
import { openSuggestions, suggestionStart, SUGGESTIONS } from "./suggestions.ts";

/** The rooms a new household is seeded with (server/db.ts). */
const SEEDED = ["Küche", "Bad", "Wohnzimmer", "Schlafzimmer", "Keller", "Garten"];
const ROOMS = SEEDED.map((name, index) => ({ id: index + 1, name }));

test("there are about a dozen suggestions, each one only once", () => {
  assert.ok(SUGGESTIONS.length >= 10 && SUGGESTIONS.length <= 15);
  assert.equal(new Set(SUGGESTIONS.map((s) => s.title)).size, SUGGESTIONS.length);
});

test("every suggestion is something the server accepts", () => {
  for (const { title, interval, room } of SUGGESTIONS) {
    assert.ok(title.length > 0 && title.length <= 120, title);
    assert.ok(Number.isInteger(interval.count) && interval.count >= 1 && interval.count <= 365, title);
    assert.ok(room === null || SEEDED.includes(room), `${title}: ${room}`);
  }
});

test("a suggestion opens the editor with its room, interval and the maintenance schedule", () => {
  const start = suggestionStart(SUGGESTIONS[0]!, ROOMS);
  assert.deepEqual(start, {
    title: "Hebeanlage putzen",
    kind: "recurring",
    interval: { count: 1, unit: "year" },
    schedule: "after_completion",
    roomId: 5,
  });
});

test("a room the household has deleted is left out", () => {
  const withoutCellar = ROOMS.filter((room) => room.name !== "Keller");
  assert.equal(suggestionStart(SUGGESTIONS[0]!, withoutCellar).roomId, null);
});

test("a room is found whatever its capitals", () => {
  assert.equal(suggestionStart(SUGGESTIONS[0]!, [{ id: 9, name: "keller" }]).roomId, 9);
});

test("what the household already has is not suggested again", () => {
  const open = openSuggestions([{ title: "hebeanlage putzen " }, { title: "Etwas anderes" }]);
  assert.equal(open.length, SUGGESTIONS.length - 1);
  assert.ok(!open.some((s) => s.title === "Hebeanlage putzen"));
});
