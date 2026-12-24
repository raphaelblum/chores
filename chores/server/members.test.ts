import { strict as assert } from "node:assert";
import { test } from "node:test";
import { openDb } from "./db.ts";
import { household, refusal } from "./fixtures.ts";
import { listMembers, setUpMembers, updateMember } from "./members.ts";

test("setup creates the two members in order, with trimmed names", () => {
  const db = openDb(":memory:");
  assert.deepEqual(listMembers(db), []);
  setUpMembers(db, { names: [" Anna ", "Ben"] });
  assert.deepEqual(
    listMembers(db).map((m) => [m.name, m.position, m.notifyService, m.notifyBroken]),
    [
      ["Anna", 0, null, false],
      ["Ben", 1, null, false],
    ],
  );
});

test("setup works only once", () => {
  const { db } = household();
  assert.equal(refusal(() => setUpMembers(db, { names: ["Cleo", "Dan"] })).status, 409);
  assert.deepEqual(listMembers(db).map((m) => m.name), ["Anna", "Ben"]);
});

test("setup refuses names that are missing, too long or the same", () => {
  const db = openDb(":memory:");
  const bad = [["Anna", " "], ["Özlem", "özlem"], ["A".repeat(31), "Ben"], ["Anna"], undefined, [1, 2]];
  for (const names of bad) {
    const refused = refusal(() => setUpMembers(db, { names } as never));
    assert.equal(refused.status, 422);
    assert.ok(refused.fields?.names);
  }
  assert.deepEqual(listMembers(db), []);
});

test("a member can be renamed, but not to the other's name", () => {
  const { db, anna } = household();
  updateMember(db, anna, { name: " anna " });
  assert.equal(listMembers(db)[0]!.name, "anna");
  assert.ok(refusal(() => updateMember(db, anna, { name: "BEN" })).fields?.name);
  assert.equal(refusal(() => updateMember(db, 99, { name: "Cleo" })).status, 404);
});

test("only the action of a single phone can be linked", () => {
  const { db, anna } = household();
  const bad = ["notify", "mobile_app_", "mobile_app_x/../y", "mobile_app_x\n", "Mobile_app_x", "", 5];
  for (const service of bad) {
    assert.equal(refusal(() => updateMember(db, anna, { notifyService: service as string })).status, 422);
  }
  updateMember(db, anna, { notifyService: "mobile_app_pixel_8" });
  assert.equal(listMembers(db)[0]!.notifyService, "mobile_app_pixel_8");
});

test("linking or unlinking clears the broken mark, renaming does not", () => {
  const { db, anna } = household();
  for (const service of ["mobile_app_pixel_8", null]) {
    db.exec("UPDATE members SET notify_broken = 1");
    updateMember(db, anna, { name: "Anna" });
    assert.equal(listMembers(db)[0]!.notifyBroken, true);
    updateMember(db, anna, { notifyService: service });
    assert.equal(listMembers(db)[0]!.notifyBroken, false);
  }
});

test("a refused phone leaves the name of the same request unchanged", () => {
  const { db, anna } = household();
  refusal(() => updateMember(db, anna, { name: "Cleo", notifyService: "notify" }));
  assert.equal(listMembers(db)[0]!.name, "Anna");
});
