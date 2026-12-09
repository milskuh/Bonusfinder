// Tests for the translation output check (no API calls).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTranslation } from "./translate";

test("checkTranslation: a brand copied from the Dutch name is kept, the product capitalised", () => {
  assert.deepEqual(checkTranslation("Soupy verse soep", { brand: "Soupy", nameEn: "fresh soup" }), {
    ok: true, value: { brand: "Soupy", nameEn: "Fresh soup" },
  });
  assert.deepEqual(checkTranslation("Alle AH Uit Eigen Keuken maaltijden", { brand: "AH Uit Eigen Keuken", nameEn: "All meals" }), {
    ok: true, value: { brand: "AH Uit Eigen Keuken", nameEn: "All meals" },
  });
});

test("checkTranslation: no brand part → null brand; whitespace squashed", () => {
  assert.deepEqual(checkTranslation("Pompoenpitbroodje", { brand: null, nameEn: "  Pumpkin  seed roll " }), {
    ok: true, value: { brand: null, nameEn: "Pumpkin seed roll" },
  });
  assert.deepEqual(checkTranslation("Pompoenpitbroodje", { brand: "", nameEn: "Pumpkin seed roll" }), {
    ok: true, value: { brand: null, nameEn: "Pumpkin seed roll" },
  });
});

test("checkTranslation: a translated or invented brand, or an empty product, is rejected", () => {
  assert.equal(checkTranslation("Alle AH Uit Eigen Keuken maaltijden", { brand: "AH From Our Own Kitchen", nameEn: "All meals" }).ok, false);
  assert.equal(checkTranslation("Soupy verse soep", { brand: "Soupy", nameEn: " " }).ok, false);
  assert.equal(checkTranslation("Soupy verse soep", { brand: 3, nameEn: "Soup" }).ok, false);
  assert.equal(checkTranslation("Soupy verse soep", null).ok, false);
});
