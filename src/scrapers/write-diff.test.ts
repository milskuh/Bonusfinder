// Unit tests for write-diff.ts: what persist.ts may leave unwritten. Run with `npm test`.
// Stored rows are shaped as Prisma returns them (Decimal columns as Prisma.Decimal),
// so the comparison is tested against the real types.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { changedFields, sameValue } from "./write-diff";

const D = (v: string) => new Prisma.Decimal(v);

// A running Jumbo offer as stored, and the same offer as the next scrape writes it
// (persist.ts step 3: prices already rounded to the column's scale).
const storedOffer = () => ({
  id: "o1",
  productId: "p1",
  salePrice: D("1.04"),
  originalPrice: D("1.39"),
  discountPercent: 25,
  offerText: "25% korting",
  pricePerUnit: D("3.1515"),
  pricePerUnitOf: "l",
  storeCategory: "Bier",
  url: "https://www.jumbo.com/aanbiedingen/grolsch/3023604",
  dealKind: "percent_off",
  dealMinQuantity: 1,
  itemPrice: D("1.04"),
  validFrom: new Date("2026-12-08T23:01:00.000Z"),
  validUntil: new Date("2026-12-13T22:59:59.000Z"),
  product: { name: "Grolsch", offers: [] },
});
const offerWrite = () => ({
  salePrice: 1.04,
  originalPrice: 1.39,
  discountPercent: 25,
  offerText: "25% korting",
  pricePerUnit: 3.1515,
  pricePerUnitOf: "l",
  storeCategory: "Bier",
  url: "https://www.jumbo.com/aanbiedingen/grolsch/3023604",
  dealKind: "percent_off",
  dealMinQuantity: 1,
  itemPrice: 1.04,
  validFrom: new Date("2026-12-08T23:01:00.000Z"),
  validUntil: new Date("2026-12-13T22:59:59.000Z"),
});

test("an offer sent with the values it already has needs no write", () => {
  assert.equal(changedFields(storedOffer(), offerWrite()), null);
});

test("every offer field that changes is seen", () => {
  const changes: [string, unknown][] = [
    ["salePrice", 0.99],
    ["salePrice", null],
    ["originalPrice", 1.49],
    ["originalPrice", null],
    ["discountPercent", 30],
    ["discountPercent", null],
    ["offerText", "2 voor 2,00"],
    ["pricePerUnit", 3.1516],
    ["pricePerUnitOf", "kg"],
    ["storeCategory", null],
    ["url", "https://www.jumbo.com/aanbiedingen/grolsch/3023605"],
    ["dealKind", "price"],
    ["dealMinQuantity", 2],
    ["itemPrice", 0.52],
    ["validFrom", new Date("2026-12-08T23:02:00.000Z")],
    ["validUntil", new Date("2026-12-20T22:59:59.000Z")],
  ];
  for (const [field, value] of changes) {
    const write = { ...offerWrite(), [field]: value };
    assert.deepEqual(changedFields(storedOffer(), write), { [field]: value }, field);
  }
});

test("a price that appears where there was none is a change", () => {
  // The first run after the Jumbo detail prices: originalPrice null → 1.39.
  const stored = { ...storedOffer(), originalPrice: null, discountPercent: null };
  assert.deepEqual(changedFields(stored, offerWrite()), { originalPrice: 1.39, discountPercent: 25 });
});

test("a stored value that was not loaded counts as changed", () => {
  const { offerText: _dropped, ...partial } = storedOffer();
  assert.deepEqual(changedFields(partial, offerWrite()), { offerText: "25% korting" });
});

test("undefined in the write leaves the column alone and is never a change", () => {
  const stored = { description: "Pak 6 blikjes", imageUrl: "https://x/a.png", contentAmount: D("1.500") };
  assert.equal(changedFields(stored, { description: undefined, imageUrl: undefined, contentAmount: undefined }), null);
  assert.equal(sameValue(null, undefined), true);
});

test("product fields: decimals, nulls and enums", () => {
  const stored = {
    category: "BIER_WIJN",
    categorySource: "source",
    subcategory: null,
    description: "6 x 330 ml",
    imageUrl: "https://x/a.png",
    url: null,
    contentAmount: D("1.980"),
    contentUnit: "l",
  };
  const same = { ...stored, contentAmount: 1.98 };
  assert.equal(changedFields(stored, same), null);
  assert.deepEqual(changedFields(stored, { ...same, contentAmount: 2 }), { contentAmount: 2 });
  assert.deepEqual(changedFields(stored, { ...same, contentAmount: null }), { contentAmount: null });
  assert.deepEqual(changedFields(stored, { ...same, subcategory: "Pils" }), { subcategory: "Pils" });
  assert.deepEqual(changedFields(stored, { ...same, url: "https://x/p" }), { url: "https://x/p" });
  assert.deepEqual(changedFields(stored, { ...same, category: "FRISDRANK", categorySource: "rule" }), {
    category: "FRISDRANK",
    categorySource: "rule",
  });
  // A product that had no size and now gets one (and the reverse, for a taken-over product).
  assert.deepEqual(changedFields({ ...stored, contentAmount: null }, same), { contentAmount: 1.98 });
});

test("sameValue: null, numbers, strings and dates are compared strictly", () => {
  assert.equal(sameValue(null, null), true);
  assert.equal(sameValue(null, 0), false);
  assert.equal(sameValue(D("0"), null), false);
  assert.equal(sameValue(D("0.00"), 0), true);
  assert.equal(sameValue(D("2.99"), 2.99), true);
  assert.equal(sameValue(D("2.99"), 2.98), false);
  assert.equal(sameValue("1", 1), false);
  assert.equal(sameValue(1, "1"), false);
  assert.equal(sameValue("", null), false);
  assert.equal(sameValue(new Date(0), new Date(0)), true);
  assert.equal(sameValue(new Date(0), new Date(1)), false);
  assert.equal(sameValue("1970-01-01T00:00:00.000Z", new Date(0)), false);
  assert.equal(sameValue(undefined, null), false);
});

test("only the changed fields are returned, for a smaller write", () => {
  const write = { ...offerWrite(), salePrice: 0.99, itemPrice: 0.99 };
  assert.deepEqual(changedFields(storedOffer(), write), { salePrice: 0.99, itemPrice: 0.99 });
});
