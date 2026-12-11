// Unit tests for src/lib/deal.ts, on deal texts and prices as the stores sent
// them on 11 December 2026. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { costForQuantity, parseDeal, salePriceMeans, type Deal } from "./deal";

const close = (actual: number | null, expected: number) =>
  assert.ok(actual != null && Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test("no text is a plain price", () => {
  assert.deepEqual(parseDeal(null, 1.49), { kind: "price", minQuantity: 1, itemPrice: 1.49 });
  assert.deepEqual(parseDeal("  ", null), { kind: "price", minQuantity: 1, itemPrice: null });
});

test("'2 voor': the bundle price comes from the text, else from the sale price", () => {
  const ah = parseDeal("2 VOOR 5.00", 5);
  assert.equal(ah.kind, "multi_buy");
  assert.equal(ah.minQuantity, 2);
  close(ah.itemPrice, 2.5);
  const plus = parseDeal("2 VOOR 4.99", 4.99);
  close(plus.itemPrice, 2.495);
  close(parseDeal("3 voor 0,99", 0.99).itemPrice, 0.33); // Aldi
  close(parseDeal("4 VOOR 9.99", 9.99).itemPrice, 2.4975);
  close(parseDeal("6 STAPELEN VOOR 29.99", 29.99).itemPrice, 29.99 / 6);
  // Hoogvliet: no price in the text, salePrice is the bundle.
  const hv = parseDeal("2 voor", 7);
  assert.equal(hv.kind, "multi_buy");
  close(hv.itemPrice, 3.5);
});

test("Gall & Gall's sale price is one bottle; every other store's is the whole set", () => {
  assert.equal(salePriceMeans("gall"), "item");
  for (const slug of ["ah", "jumbo", "plus", "dekamarkt", "hoogvliet", "aldi", undefined]) {
    assert.equal(salePriceMeans(slug), "set");
  }
});

test("'2 voor' at Gall & Gall: the sale price is one bottle, the text the set", () => {
  for (const means of ["item", "set"] as const) {
    const d = parseDeal("2 voor 69,-", 35.99, means);
    assert.ok(d.kind === "multi_buy");
    assert.equal(d.setPrice, 69);
    assert.equal(d.shelfPrice, 35.99);
    close(d.itemPrice, 34.5);
  }
});

test("'1+1 gratis' and '2e gratis': the sale price is the set (one item's price); AH and Jumbo send none", () => {
  const plus = parseDeal("1+1 GRATIS", 2.99);
  assert.equal(plus.kind, "free_items");
  assert.equal(plus.minQuantity, 2);
  close(plus.itemPrice, 1.495);
  const deka = parseDeal("1+2 GRATIS", 7.89);
  assert.equal(deka.minQuantity, 3);
  close(deka.itemPrice, 7.89 / 3);
  // PLUS "2+1 gratis": the price of the two you pay for (47,97 regular for three).
  const pampers = parseDeal("2+1 GRATIS", 31.98);
  assert.ok(pampers.kind === "free_items" && pampers.pay === 2 && pampers.free === 1);
  close(pampers.itemPrice, 10.66);
  close(pampers.shelfPrice, 15.99);
  const ah = parseDeal("2e GRATIS", null);
  assert.ok(ah.kind === "free_items" && ah.pay === 1 && ah.free === 1);
  assert.equal(ah.itemPrice, null);
  assert.equal(parseDeal("1 + 1 Gratis", null).itemPrice, null);
});

test("'2e halve prijs': PLUS and DekaMarkt price the two, Gall one bottle", () => {
  const plus = parseDeal("2E HALVE PRIJS", 2.38); // 3,18 regular for two
  assert.ok(plus.kind === "half_price" && plus.nth === 2);
  close(plus.itemPrice, 1.19);
  close(parseDeal("2e halve PRIJS", 3.53).itemPrice, 1.765); // DekaMarkt, 4,70 for two
  const gall = parseDeal("2e halve prijs", 9.99, "item");
  assert.ok(gall.kind === "half_price");
  close(gall.setPrice, 14.985);
  close(gall.itemPrice, 7.4925);
  assert.equal(parseDeal("2e halve prijs", null).itemPrice, null); // Jumbo
});

test("percentage and euro discounts keep the stored (already discounted) price", () => {
  assert.deepEqual(parseDeal("25% KORTING", null), { kind: "percent_off", minQuantity: 1, itemPrice: null, percent: 25 });
  assert.deepEqual(parseDeal("60% KORTING", 1.99), { kind: "percent_off", minQuantity: 1, itemPrice: 1.99, percent: 60 });
  assert.deepEqual(parseDeal("2 EURO KORTING", null), { kind: "amount_off", minQuantity: 1, itemPrice: null, amountOff: 2 });
  assert.deepEqual(parseDeal("4,00 korting", null), { kind: "amount_off", minQuantity: 1, itemPrice: null, amountOff: 4 });
  assert.equal(parseDeal("2.00 KORTING", null).kind, "amount_off");
});

test("a price per weight has no price per item", () => {
  assert.deepEqual(parseDeal("100 GRAM VOOR 1.99", 1.99), { kind: "weight_price", minQuantity: 1, itemPrice: null });
  assert.deepEqual(parseDeal("1,59 per 100 gram", null), { kind: "weight_price", minQuantity: 1, itemPrice: null });
});

test("plain prices in their many spellings", () => {
  for (const [text, sale, item] of [
    ["VOOR 3.49", 3.49, 3.49],
    ["voor 2,99", 2.99, 2.99],
    ["per stuk 1,49", 1.49, 1.49],
    ["per stuk", 0.49, 0.49], // Hoogvliet
    ["per fles", 1.79, 1.79],
    ["per 500 gram", 2.99, 2.99], // Hoogvliet: the pack it sells
    ["360 gram 4,99", 4.99, 4.99],
    ["12-pack 12,49", 12.49, 12.49],
    ["1,5 kilo 3,29", 3.29, 3.29],
  ] as const) {
    assert.deepEqual(parseDeal(text, sale), { kind: "price", minQuantity: 1, itemPrice: item }, text);
  }
});

test("'vanaf' is a from-price, taken from the text when the store sends no price", () => {
  assert.deepEqual(parseDeal("vanaf 4,99", 4.99), { kind: "from_price", minQuantity: 1, itemPrice: 4.99 });
  assert.deepEqual(parseDeal("Vanaf 4,99", null), { kind: "from_price", minQuantity: 1, itemPrice: 4.99 });
});

test("tiered discounts keep the price of one item", () => {
  assert.deepEqual(parseDeal("6 blik = 5% korting tot 24 blik = 20% korting", 2.29), {
    kind: "tiered",
    minQuantity: 1,
    itemPrice: 2.29,
  });
  assert.equal(parseDeal("2 stapelen tot 50%", null).kind, "tiered");
});

test("labels are not deals", () => {
  for (const text of ["Op=Op", "BONUS", "Feestfavoriet", "NIEUW Cadeautip!", "Exclusief bij Gall OP=OP", "Gratis verzending Cadeautip!"]) {
    assert.equal(parseDeal(text, 3.49).kind, "label", text);
  }
  assert.equal(parseDeal("Op=Op", 0.99).itemPrice, 0.99);
});

test("unreadable text keeps the sale price as one item, as before", () => {
  assert.deepEqual(parseDeal("heel brood 1,79", 1.79), { kind: "unknown", minQuantity: 1, itemPrice: 1.79 });
});

// --- costForQuantity -------------------------------------------------------

const cost = (d: Deal, q: number) => costForQuantity(d, q);

test("plain price: quantity × price", () => {
  assert.deepEqual(cost(parseDeal(null, 1.29), 3), { totalCents: 387, received: 3 });
  assert.equal(cost(parseDeal("25% KORTING", null), 1), null);
});

test("'2 voor 5,00': whole bundles; one item gets you two", () => {
  const d = parseDeal("2 VOOR 5.00", 5);
  assert.deepEqual(cost(d, 2), { totalCents: 500, received: 2 });
  assert.deepEqual(cost(d, 1), { totalCents: 500, received: 2 });
  assert.deepEqual(cost(d, 3), { totalCents: 1000, received: 4 });
});

test("'2 voor 69,-' at Gall: a single bottle at its own price when that's cheaper", () => {
  const d = parseDeal("2 voor 69,-", 35.99, "item");
  assert.deepEqual(cost(d, 1), { totalCents: 3599, received: 1 });
  assert.deepEqual(cost(d, 2), { totalCents: 6900, received: 2 });
  assert.deepEqual(cost(d, 3), { totalCents: 6900 + 3599, received: 3 });
});

test("'1+1 gratis': one item costs as much as the set, so you get two", () => {
  const d = parseDeal("1+1 GRATIS", 2.99);
  assert.deepEqual(cost(d, 1), { totalCents: 299, received: 2 });
  assert.deepEqual(cost(d, 2), { totalCents: 299, received: 2 });
  assert.deepEqual(cost(d, 3), { totalCents: 598, received: 4 });
  // PLUS Pickwick "2+1 gratis" at 4,38 (6,57 regular for three).
  const twoPlusOne = parseDeal("2+1 GRATIS", 4.38);
  assert.deepEqual(cost(twoPlusOne, 1), { totalCents: 219, received: 1 });
  assert.deepEqual(cost(twoPlusOne, 2), { totalCents: 438, received: 3 });
  assert.deepEqual(cost(twoPlusOne, 4), { totalCents: 657, received: 4 });
  assert.equal(cost(parseDeal("1+1 gratis", null), 2), null);
});

test("'2e halve prijs': every second item at half price", () => {
  const d = parseDeal("2E HALVE PRIJS", 5.98); // PLUS Tasty Basics, 3,99 each
  assert.deepEqual(cost(d, 1), { totalCents: 399, received: 1 });
  assert.deepEqual(cost(d, 2), { totalCents: 598, received: 2 });
  assert.deepEqual(cost(d, 3), { totalCents: 997, received: 3 });
});

test("a price per weight can't be priced per item", () => {
  assert.equal(cost(parseDeal("100 GRAM VOOR 1.99", 1.99), 1), null);
});
