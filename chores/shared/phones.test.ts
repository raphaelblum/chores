import assert from "node:assert/strict";
import { test } from "node:test";
import { PHONE_SERVICE, phoneLabel } from "./phones.ts";

test("a phone is named after its action", () => {
  assert.equal(phoneLabel("mobile_app_pixel_8"), "Pixel 8");
  assert.equal(phoneLabel("mobile_app_raphaels__handy"), "Raphaels Handy");
});

test("product names keep their own spelling", () => {
  assert.equal(phoneLabel("mobile_app_annas_iphone"), "Annas iPhone");
  assert.equal(phoneLabel("mobile_app_iphone_se"), "iPhone SE");
  assert.equal(phoneLabel("mobile_app_ipad"), "iPad");
});

test("only the action of one phone counts as a phone", () => {
  assert.equal(PHONE_SERVICE.test("mobile_app_pixel_8"), true);
  assert.equal(PHONE_SERVICE.test("notify"), false);
  assert.equal(PHONE_SERVICE.test("mobile_app_"), false);
  assert.equal(PHONE_SERVICE.test("mobile_app_pixel/../notify"), false);
  assert.equal(PHONE_SERVICE.test("mobile_app_Pixel"), false);
});
