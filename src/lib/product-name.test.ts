import { test } from "node:test";
import assert from "node:assert/strict";
import { displayName } from "./product-name";

const p = { name: "Soupy verse soep", nameEn: "Fresh soup", nameBrand: "Soupy" };

test("displayName: English shows the brand part and the English product", () => {
  assert.deepEqual(displayName(p, "en"), { brand: "Soupy", name: "Fresh soup", full: "Soupy Fresh soup" });
  assert.deepEqual(displayName({ ...p, nameBrand: null }, "en"), { brand: null, name: "Fresh soup", full: "Fresh soup" });
});

test("displayName: Dutch, or English without a translation, shows the Dutch name", () => {
  assert.deepEqual(displayName(p, "nl"), { brand: null, name: "Soupy verse soep", full: "Soupy verse soep" });
  assert.deepEqual(displayName({ name: "Soupy verse soep", nameEn: null }, "en"), { brand: null, name: "Soupy verse soep", full: "Soupy verse soep" });
});
