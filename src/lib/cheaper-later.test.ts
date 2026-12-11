// Unit tests for the "cheaper soon" rule on deal cards. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cheaperLater, type LaterOffer } from "./cheaper-later";

const MON = new Date("2026-12-14T00:00:00+01:00");
const THU = new Date("2026-12-10T00:00:00+01:00");
const jumbo = { slug: "jumbo", name: "Jumbo" };
const ah = { slug: "ah", name: "Albert Heijn" };

type Over = { offerText?: string | null; brand?: string | null; nameBrand?: string | null; name?: string; contentAmount?: string | null };
const current = (salePrice: number | null, over: Over = {}) => ({
  salePrice,
  offerText: over.offerText ?? null,
  supermarketSlug: "ah",
  product: {
    name: over.name ?? "Douwe Egberts Aroma Rood",
    brand: over.brand === undefined ? "Douwe Egberts" : over.brand,
    nameBrand: over.nameBrand ?? null,
    contentAmount: over.contentAmount === undefined ? "500" : over.contentAmount,
  },
});
const later = (salePrice: number | null, supermarket = jumbo, validFrom = MON, offerText: string | null = null): LaterOffer => ({
  salePrice,
  offerText,
  validFrom,
  supermarket,
});

test("a cheaper offer that starts later is returned with its price, start and store", () => {
  assert.deepEqual(cheaperLater(current(5.49), [later(4.99)]), {
    price: "4.99",
    validFrom: MON.toISOString(),
    supermarket: jumbo,
  });
});

test("nothing when the later offer is not cheaper, or cheaper by less than 10 cents", () => {
  assert.equal(cheaperLater(current(5.49), [later(5.49)]), null);
  assert.equal(cheaperLater(current(5.49), [later(5.99)]), null);
  assert.equal(cheaperLater(current(5.49), [later(5.40)]), null);
  assert.ok(cheaperLater(current(5.49), [later(5.39)]));
});

test("the cheapest later offer wins; on a tie, the earliest start", () => {
  const r = cheaperLater(current(5.49), [later(4.79, jumbo, MON), later(4.49, ah, MON), later(4.49, jumbo, THU)]);
  assert.equal(r?.price, "4.49");
  assert.equal(r?.supermarket.slug, "jumbo");
  assert.equal(r?.validFrom, THU.toISOString());
});

test("multi-buy deals are never compared, on either side", () => {
  assert.equal(cheaperLater(current(3.99, { offerText: "1+1 gratis" }), [later(2.99)]), null);
  assert.equal(cheaperLater(current(5.49), [later(4.99, jumbo, MON, "2 voor 4.99")]), null);
  assert.equal(cheaperLater(current(5.49), [later(2.49, jumbo, MON, "2e halve prijs")]), null);
  // A plain price label is fine.
  assert.ok(cheaperLater(current(5.49), [later(4.99, jumbo, MON, "nu 4.99")]));
});

test("offers without a sale price are skipped", () => {
  assert.equal(cheaperLater(current(null), [later(4.99)]), null);
  assert.equal(cheaperLater(current(5.49), [later(null)]), null);
});

test("a brandless product is only compared within its own store", () => {
  const kip = { brand: null, name: "Kipfilet" };
  assert.equal(cheaperLater(current(7.99, kip), [later(5.99, jumbo)]), null);
  assert.equal(cheaperLater(current(7.99, kip), [later(5.99, ah)])?.price, "5.99");
});

test("the brand read from the name counts as a brand", () => {
  const cola = { brand: null, nameBrand: "Coca-Cola", name: "Coca-Cola Zero" };
  assert.equal(cheaperLater(current(2.49, cola), [later(1.99, jumbo)])?.price, "1.99");
});

test("without a pack size, only the same store is compared", () => {
  const cola = { brand: null, nameBrand: "Coca-Cola", name: "Coca-Cola", contentAmount: null };
  assert.equal(cheaperLater(current(1.79, cola), [later(1.49, jumbo)]), null);
  assert.equal(cheaperLater(current(1.79, cola), [later(1.49, ah)])?.price, "1.49");
});

test("Gall & Gall is compared with itself only, never with a supermarket", () => {
  const gall = { slug: "gall", name: "Gall & Gall" };
  assert.equal(cheaperLater(current(12.99), [later(9.99, gall)]), null);
  const atGall = { ...current(12.99), supermarketSlug: "gall" };
  assert.equal(cheaperLater(atGall, [later(9.99, ah)]), null);
  assert.equal(cheaperLater(atGall, [later(9.99, gall)])?.price, "9.99");
});

test("promo labels as product names are not compared", () => {
  assert.equal(cheaperLater(current(2.99, { name: "OP=OP SINT" }), [later(1.99, ah)]), null);
});
