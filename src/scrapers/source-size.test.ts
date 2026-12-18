// Unit tests for source-size.ts. The labels are real ones from the stores'
// sources (December 2026); the store is named with each.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSourceSize, sharedSize, sourceSizeFromParts } from "./source-size";

const size = (contentAmount: number, contentUnit: "kg" | "l" | "stuk") => ({ contentAmount, contentUnit });

test("one weight or volume, any spelling", () => {
  assert.deepEqual(parseSourceSize("Zak 500 gram"), size(0.5, "kg")); // Jumbo
  assert.deepEqual(parseSourceSize("500 G"), size(0.5, "kg")); // Jumbo product
  assert.deepEqual(parseSourceSize("Per 550 g"), size(0.55, "kg")); // PLUS
  assert.deepEqual(parseSourceSize("750 g"), size(0.75, "kg")); // Aldi
  assert.deepEqual(parseSourceSize("1 KILO"), size(1, "kg")); // Dirk
  assert.deepEqual(parseSourceSize("370.5 GRM"), size(0.371, "kg")); // Jumbo
  assert.deepEqual(parseSourceSize("Fles 700 ml"), size(0.7, "l")); // Jumbo
  assert.deepEqual(parseSourceSize("Alle flessen à 75 cl"), size(0.75, "l")); // PLUS
  assert.deepEqual(parseSourceSize("Alle flessen à 1,5 liter"), size(1.5, "l")); // Jumbo
  assert.deepEqual(parseSourceSize("1.5 L"), size(1.5, "l"));
  assert.deepEqual(parseSourceSize("0.75 l"), size(0.75, "l")); // Aldi
  assert.deepEqual(parseSourceSize("1 liter"), size(1, "l")); // Lidl
  assert.deepEqual(parseSourceSize("300 gram 3,99"), size(0.3, "kg")); // DekaMarkt chip: the price is no size
});

test("multipacks are the total", () => {
  assert.deepEqual(parseSourceSize("6X33CL"), size(1.98, "l")); // Gall & Gall
  assert.deepEqual(parseSourceSize("4X6X33CL"), size(7.92, "l")); // Gall & Gall
  assert.deepEqual(parseSourceSize("4 x 1,5 l"), size(6, "l")); // AH
  assert.deepEqual(parseSourceSize("20x250 ml"), size(5, "l")); // Aldi
  assert.deepEqual(parseSourceSize("Tray blikken á 24x250ml"), size(6, "l")); // Jumbo
  assert.deepEqual(parseSourceSize("24 x 250 ml"), size(6, "l"));
});

test("counts of two or more pieces; one piece is no size", () => {
  assert.deepEqual(parseSourceSize("6 stuks"), size(6, "stuk")); // Aldi
  assert.deepEqual(parseSourceSize("Schaal 2 stuks"), size(2, "stuk")); // Jumbo
  assert.deepEqual(parseSourceSize("Per 12 st"), size(12, "stuk")); // PLUS
  assert.equal(parseSourceSize("Per stuk"), null);
  assert.equal(parseSourceSize("per stuk"), null); // AH
  assert.equal(parseSourceSize("1 Stk."), null); // Lidl
  assert.equal(parseSourceSize("Los, per stuk"), null);
});

test("ranges, choices and estimates give no size", () => {
  assert.equal(parseSourceSize("175-250 g"), null); // Aldi
  assert.equal(parseSourceSize("750-1000 ml"), null); // PLUS
  assert.equal(parseSourceSize("6x 350 of 6x 400 gram"), null); // Jumbo
  assert.equal(parseSourceSize("33 cl en 50 cl"), null); // PLUS
  assert.equal(parseSourceSize("750 ml/2-pack"), null); // Aldi
  assert.equal(parseSourceSize("ca. 530 g"), null); // AH
  assert.equal(parseSourceSize("Ca. 200 g"), null); // Aldi
  assert.equal(parseSourceSize("Ca. 650 gram"), null); // DekaMarkt
  assert.equal(parseSourceSize("Van € 2.79 tot € 5.49"), null); // DekaMarkt
  assert.equal(parseSourceSize("1X50CL-1X70CL"), null); // Gall & Gall: two drinks
  assert.equal(parseSourceSize("Krat, set à 6 flesjes of blikjes of los blik à 50 cl"), null); // Jumbo
});

test("an exclusion names another product's size", () => {
  // PLUS: until December 2026 this gave Ajax 1 l.
  assert.equal(parseSourceSize("Alle Ajax M.U.V. Ajax allesreiniger fles 1000 ml"), null);
  assert.equal(parseSourceSize("muv 1000 ml"), null);
});

test("a count of items at a size is no pack size (the item's, or the set's?)", () => {
  assert.equal(parseSourceSize("Tray met 24 blikken à 33cl"), null); // Jumbo: 0,33 l was the can
  assert.equal(parseSourceSize("Alle sets van 8 blikjes à 15 cl"), null); // PLUS
  // Packaging words before "à" are fine: the size is the pack's.
  assert.deepEqual(parseSourceSize("Alle flessen à 75 cl"), size(0.75, "l"));
  assert.deepEqual(parseSourceSize("Tray blikken á 24x250ml"), size(6, "l"));
});

test("counts of something else are no pack size", () => {
  assert.equal(parseSourceSize("50 capsules"), null); // Aldi
  assert.equal(parseSourceSize("65 of 75 wasbeurten"), null); // Dirk
  assert.equal(parseSourceSize("2-3 pers|15 min"), null); // AH
  assert.equal(parseSourceSize("Inhoud: 2 stuks, 300 ml"), null); // Aldi: two sizes
});

test("nothing, no unit or an unclear number: no size", () => {
  assert.equal(parseSourceSize(null), null);
  assert.equal(parseSourceSize(undefined), null);
  assert.equal(parseSourceSize(""), null);
  assert.equal(parseSourceSize("   "), null);
  assert.equal(parseSourceSize("2X6XFL"), null); // Gall & Gall: no volume
  assert.equal(parseSourceSize("Diverse soorten"), null);
  assert.equal(parseSourceSize("1.000 g"), null); // thousands or decimal: not a guess to make
  assert.equal(parseSourceSize("0 g"), null);
});

test("a unit letter inside a word is no unit", () => {
  assert.equal(parseSourceSize("2 lagen"), null);
  assert.equal(parseSourceSize("3 grillworsten"), null);
});

test("the same size twice is one size", () => {
  assert.deepEqual(parseSourceSize("500 g, 500 gram"), size(0.5, "kg"));
});

test("the longest labels", () => {
  const long = "Feestelijk PLUS Luxe Appelstol met amandelspijs en rozijnen, ambachtelijk gebakken, per 550 g";
  assert.deepEqual(parseSourceSize(long), size(0.55, "kg"));
});

test("sourceSizeFromParts: Hoogvliet's separate amount and unit", () => {
  assert.deepEqual(sourceSizeFromParts("750", "Gram"), size(0.75, "kg"));
  assert.deepEqual(sourceSizeFromParts(12, "Stuks"), size(12, "stuk"));
  assert.equal(sourceSizeFromParts("1", "Stuk"), null);
  assert.equal(sourceSizeFromParts(null, "Gram"), null);
  assert.equal(sourceSizeFromParts("750", null), null);
  assert.equal(sourceSizeFromParts("", "Gram"), null);
});

test("sharedSize: only when every product has the same size", () => {
  assert.equal(sharedSize([]), null);
  assert.deepEqual(sharedSize([size(1.5, "l")]), size(1.5, "l"));
  assert.deepEqual(sharedSize(Array(13).fill(size(1.5, "l"))), size(1.5, "l")); // Jumbo Fanta, 13 products
  assert.equal(sharedSize([size(0.12, "kg"), size(0.225, "kg")]), null); // Jumbo Stegeman
  assert.equal(sharedSize([size(0.15, "kg"), null]), null); // one product without size
  assert.equal(sharedSize([null]), null);
  assert.equal(sharedSize([size(2, "stuk"), size(0.15, "kg")]), null);
});
