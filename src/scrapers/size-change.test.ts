// Unit tests for recognising a deal whose pack size changed. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchSizeChanges, type SizeChangeCandidate, type SizeChangeDeal } from "./size-change";

const week = new Date("2026-11-25T23:00:00Z"); // Thursday 26 Nov, Dutch time
const deal = (over: Partial<SizeChangeDeal> = {}): SizeChangeDeal => ({
  name: "Pannenkoeken",
  brand: null,
  salePrice: 1.99,
  validFrom: week,
  ...over,
});
const cand = (productId: string, over: Partial<SizeChangeDeal> = {}): SizeChangeCandidate => ({
  productId,
  ...deal(over),
});

test("a deal that lost its old key keeps the product of the same running deal", () => {
  const m = matchSizeChanges([deal()], [cand("old")]);
  assert.deepEqual([...m], [[0, "old"]]);
});

test("name and brand compare without case or extra spaces", () => {
  const m = matchSizeChanges([deal({ name: "  pannenkoeken ", brand: "" })], [cand("old")]);
  assert.equal(m.get(0), "old");
});

test("offers already matched by key are left alone", () => {
  assert.equal(matchSizeChanges([null], [cand("old")]).size, 0);
});

test("a different price, name, brand or week is a different deal", () => {
  const candidates = [cand("old")];
  for (const over of [
    { salePrice: 2.49 },
    { salePrice: null },
    { name: "Poffertjes" },
    { brand: "Jan" },
    { validFrom: new Date("2026-12-02T23:00:00Z") },
  ]) {
    assert.equal(matchSizeChanges([deal(over)], candidates).size, 0, JSON.stringify(over));
  }
});

test("two scraped offers with the same name, brand, week and price match nothing", () => {
  assert.equal(matchSizeChanges([deal(), deal()], [cand("old")]).size, 0);
});

test("two products with the same name, brand, week and price match nothing", () => {
  assert.equal(matchSizeChanges([deal()], [cand("a"), cand("b")]).size, 0);
});

test("one product with two running offers in the same week still counts once", () => {
  assert.equal(matchSizeChanges([deal()], [cand("old"), cand("old")]).get(0), "old");
});

test("a product is taken over by at most one offer", () => {
  const next = new Date("2026-12-02T23:00:00Z");
  const m = matchSizeChanges(
    [deal(), deal({ validFrom: next })],
    [cand("old"), cand("old", { validFrom: next })],
  );
  assert.equal(m.size, 1);
});

test("price-less promos match on their name", () => {
  const m = matchSizeChanges([deal({ salePrice: null })], [cand("old", { salePrice: null })]);
  assert.equal(m.get(0), "old");
});
