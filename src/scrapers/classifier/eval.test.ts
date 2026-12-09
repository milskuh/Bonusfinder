// Covers the eval scoring (eval.ts) and keeps golden-set.json well-formed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Category } from "@prisma/client";
import { FOOD_CATEGORIES, NON_FOOD_CATEGORIES, formatReport, isNonFoodInFood, score, type GoldenItem, type GoldenSet } from "./eval";

const item = (name: string, expected: string, store = "aldi"): GoldenItem => ({
  productId: null, name, brand: null, store, storeLabel: null, expected, origin: "sample", note: null,
});

test("score counts accuracy per store and per expected category", () => {
  const items = [item("Kipfilet", "VLEES"), item("Krabmeubel", "HUISDIER"), item("Brie", "KAAS", "ah"), item("Onbekend", "OVERIG", "ah")];
  const predicted: Record<string, string | null> = { Kipfilet: "VLEES", Krabmeubel: "VIS", Brie: "KAAS", Onbekend: null };
  const r = score(items, (i) => ({ category: predicted[i.name] }));
  assert.deepEqual(r.overall, { total: 3, correct: 2 });
  assert.deepEqual(r.byStore.get("aldi"), { total: 2, correct: 1 });
  assert.deepEqual(r.byExpected.get("HUISDIER"), { total: 1, correct: 0 });
  assert.equal(r.wronglyIn.get("VIS"), 1);
  assert.equal(r.skipped.length, 1);
  assert.deepEqual(r.nonFoodInFood.map((w) => w.name), ["Krabmeubel"]);
  assert.match(formatReport(r, "t"), /Non-food in a food category:\*\* 1/);
});

test("non-food in food: only a non-food product predicted into a food category", () => {
  assert.equal(isNonFoodInFood("OVERIG", "VIS"), true);
  assert.equal(isNonFoodInFood("OVERIG", "HUISHOUDEN"), false);
  assert.equal(isNonFoodInFood("VLEES", "OVERIG"), false);
  assert.equal(isNonFoodInFood("BABY_KIND", "ZUIVEL"), false); // Baby & kind is on neither side
});

test("every category is classed as food, non-food, or Baby & kind", () => {
  const all = [...Object.keys(Category), "MAALTIJDEN", "ALCOHOLVRIJ"];
  for (const c of all) {
    const sides = [FOOD_CATEGORIES.has(c), NON_FOOD_CATEGORIES.has(c), c === "BABY_KIND"].filter(Boolean).length;
    assert.equal(sides, 1, c);
  }
});

test("golden-set.json: valid categories, no duplicate products", () => {
  const golden = JSON.parse(readFileSync(path.join(__dirname, "golden-set.json"), "utf8")) as GoldenSet;
  const valid = new Set([...Object.keys(Category), "MAALTIJDEN", "ALCOHOLVRIJ"]);
  const ids = new Set<string>();
  for (const i of golden.items) {
    assert.ok(valid.has(i.expected), `unknown category ${i.expected} for "${i.name}"`);
    if (i.productId) {
      assert.ok(!ids.has(i.productId), `duplicate product ${i.productId}`);
      ids.add(i.productId);
    }
  }
  assert.ok(golden.items.length >= 300);
});
