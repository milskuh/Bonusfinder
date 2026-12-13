// Unit tests for normalize.ts. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePrice, statedDiscountPercent } from "./normalize";

test("statedDiscountPercent reads a plain percentage deal", () => {
  assert.equal(statedDiscountPercent("25% korting"), 25); // Jumbo, AH
  assert.equal(statedDiscountPercent("50% KORTING"), 50);
  assert.equal(statedDiscountPercent("12,5% korting"), 12.5);
  assert.equal(statedDiscountPercent("halve prijs"), 50);
});

test("statedDiscountPercent is null for texts that state no single percentage", () => {
  for (const text of [
    "1+1 gratis",
    "2e halve prijs", // half off the second item only
    "2 voor 5,00",
    "4,00 korting",
    "6 blik = 5% korting tot 24 blik = 20% korting", // tiered
    "0% korting",
    "100% korting",
    "",
  ]) {
    assert.equal(statedDiscountPercent(text), null, text);
  }
  assert.equal(statedDiscountPercent(null), null);
});

test("normalizePrice still derives the percentage from a was/now pair", () => {
  assert.deepEqual(normalizePrice({ salePrice: 1.49, originalPrice: 1.99, offerText: null }), {
    salePrice: 1.49,
    originalPrice: 1.99,
    discountPercent: 25,
    offerText: null,
  });
  // A multi-buy never gets a percentage, even with a strikethrough price.
  assert.equal(normalizePrice({ salePrice: 5, originalPrice: 7, offerText: "2 voor 5,00" }).discountPercent, null);
});
