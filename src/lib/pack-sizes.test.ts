// Unit tests for src/lib/pack-sizes.ts, on size texts as DekaMarkt, Dirk and
// Hoogvliet sent them on 13 December 2026. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { packSizes, unitPriceRange } from "./pack-sizes";

test("one size keeps the stored size", () => {
  assert.deepEqual(packSizes("Zakken met 48 stuks", 48, "stuk"), { kind: "one" });
  assert.deepEqual(packSizes("Fles 1.5 liter.", 1.5, "l"), { kind: "one" });
  assert.deepEqual(packSizes(null, 48, "stuk"), { kind: "one" });
  assert.deepEqual(packSizes("Pak 16 of 36 stuks.", null, null), { kind: "one" });
  // A multipack deal over a single can: one size named, the stored size stands.
  assert.deepEqual(packSizes("Blik 33 cl.", 3.96, "l"), { kind: "one" });
  // A count and a weight for the same pack (Aldi, Dirk).
  assert.deepEqual(packSizes("8 stuks, 200 g.", 0.2, "kg"), { kind: "one" });
  assert.deepEqual(packSizes("Pak 5 stuks à 70 gram.", 5, "stuk"), { kind: "one" });
  assert.deepEqual(packSizes("10 stuks van 60g, alleen opwarmen", 0.6, "kg"), { kind: "one" });
});

test("only sizes in the product's unit count", () => {
  assert.deepEqual(packSizes("Alle pakken van 2-4 stuks of 245-380 gram", 2, "stuk"), { kind: "range", min: 2, max: 4 });
  assert.deepEqual(packSizes("Fles 750 ml of 1 liter.", 0.75, "l"), { kind: "range", min: 0.75, max: 1 });
});

test("several sizes at one price give a range", () => {
  assert.deepEqual(packSizes("Pak 16 of 36 stuks.", 36, "stuk"), { kind: "range", min: 16, max: 36 });
  assert.deepEqual(packSizes("Zak 115 of 180 gram.", 0.18, "kg"), { kind: "range", min: 0.115, max: 0.18 });
  assert.deepEqual(packSizes("Inhoud 180, 340 of 450 ml.", 0.45, "l"), { kind: "range", min: 0.18, max: 0.45 });
  assert.deepEqual(packSizes("Pak 16 - 20 stuks.", 20, "stuk"), { kind: "range", min: 16, max: 20 });
  assert.deepEqual(packSizes("Alle pakken van 8-24 stuks", 8, "stuk"), { kind: "range", min: 8, max: 24 });
  assert.deepEqual(packSizes("Alle flessen van 0.5 en 0.7 liter", 0.7, "l"), { kind: "range", min: 0.5, max: 0.7 });
  assert.deepEqual(packSizes("Fles van 0.7 of 1 liter", 1, "l"), { kind: "range", min: 0.7, max: 1 });
  assert.deepEqual(packSizes("Doosjes met 5 - 25 stuks", 5, "stuk"), { kind: "range", min: 5, max: 25 });
  assert.deepEqual(packSizes("Stuk 650 - 675 gram.", 0.675, "kg"), { kind: "range", min: 0.65, max: 0.675 });
});

test("a comma before three digits is a list, otherwise a decimal", () => {
  assert.deepEqual(packSizes("Alle zakken 300,400 of 500 gram", 0.5, "kg"), { kind: "range", min: 0.3, max: 0.5 });
  assert.deepEqual(packSizes("Fles 0,75 of 1,5 liter", 1.5, "l"), { kind: "range", min: 0.75, max: 1.5 });
});

test("a multiplier counts", () => {
  assert.deepEqual(packSizes("Pak 4 x 100 gram.", 0.4, "kg"), { kind: "one" });
  assert.deepEqual(packSizes("Pak 4 x 100 gram of 6 x 100 gram.", 0.4, "kg"), { kind: "range", min: 0.4, max: 0.6 });
});

test("sizes that can't be pinned down are unclear", () => {
  // The price differs per variant.
  assert.deepEqual(packSizes("Pak 125 of 150 gram. Van € 2.79 tot € 3.69.", 0.15, "kg"), { kind: "unclear" });
  // A count of packs or cans.
  assert.deepEqual(packSizes("Pak 64 of 80 stuks of 8 pakjes. OP=OP", 80, "stuk"), { kind: "unclear" });
  assert.deepEqual(
    packSizes("Pak met 4 of 6 blikken of flesjes van 0,3 - 0,5 liter", 0.3, "l"),
    { kind: "unclear" },
  );
  // The stored size is none of the sizes named.
  assert.deepEqual(packSizes("Blik 33 of 50 cl.", 3.96, "l"), { kind: "unclear" });
});

test("unitPriceRange divides one item's price over the sizes", () => {
  assert.deepEqual(unitPriceRange(5.49, { kind: "range", min: 16, max: 36 }), { low: 0.1525, high: 0.3431 });
  assert.equal(unitPriceRange(null, { kind: "range", min: 16, max: 36 }), null);
  assert.equal(unitPriceRange(5.49, { kind: "one" }), null);
  assert.equal(unitPriceRange(5.49, { kind: "unclear" }), null);
});
