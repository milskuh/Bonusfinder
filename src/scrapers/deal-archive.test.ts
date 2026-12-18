// Unit tests for deal-archive.ts: what persist.ts keeps of an offer that ended.
// Run with `npm test`. Expired offers are shaped as Prisma returns them for
// ARCHIVED_OFFER_FIELDS (Decimal columns as Prisma.Decimal).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { ARCHIVED_OFFER_FIELDS, archiveRows, type ExpiredOffer } from "./deal-archive";

const D = (v: string) => new Prisma.Decimal(v);

// A plain Jumbo price deal that ended on Sunday 14 December 2026.
const plain = (over: Partial<ExpiredOffer> = {}): ExpiredOffer => ({
  id: "o1",
  productId: "p1",
  supermarketId: "jumbo",
  salePrice: D("2.19"),
  originalPrice: D("2.79"),
  salePriceMax: null,
  originalPriceMax: null,
  discountPercent: 22,
  offerText: "voor 2,19",
  dealKind: "price",
  dealMinQuantity: 1,
  itemPrice: D("2.19"),
  pricePerUnit: D("4.3800"),
  pricePerUnitOf: "kg",
  validFrom: new Date("2026-12-08T00:00:00Z"),
  validUntil: new Date("2026-12-14T23:59:59Z"),
  createdAt: new Date("2026-12-07T05:12:00Z"),
  ...over,
});

test("no expired offers: nothing to archive", () => {
  assert.deepEqual(archiveRows([]), []);
});

test("one offer: every stored value kept, under the offer's own id", () => {
  const [row] = archiveRows([plain()]);
  assert.equal(row.id, "o1");
  assert.equal(row.productId, "p1");
  assert.equal(row.supermarketId, "jumbo");
  assert.ok(D("2.19").equals(row.salePrice as Prisma.Decimal));
  assert.ok(D("2.79").equals(row.originalPrice as Prisma.Decimal));
  assert.equal(row.discountPercent, 22);
  assert.equal(row.offerText, "voor 2,19");
  assert.equal(row.dealKind, "price");
  assert.equal(row.pricePerUnitOf, "kg");
  assert.deepEqual(row.validFrom, new Date("2026-12-08T00:00:00Z"));
  assert.deepEqual(row.validUntil, new Date("2026-12-14T23:59:59Z"));
});

test("first sighting moves to firstSeenAt; archivedAt is left to the database", () => {
  const [row] = archiveRows([plain()]);
  assert.deepEqual(row.firstSeenAt, new Date("2026-12-07T05:12:00Z"));
  assert.equal("createdAt" in row, false);
  assert.equal(row.archivedAt, undefined);
});

test("every archived field is a DealArchive column", () => {
  const columns = new Set<string>(Object.values(Prisma.DealArchiveScalarFieldEnum));
  for (const key of Object.keys(archiveRows([plain()])[0])) assert.ok(columns.has(key), key);
  // ...and every Offer field the archive reads, except createdAt (renamed), is one.
  for (const key of Object.keys(ARCHIVED_OFFER_FIELDS)) {
    if (key !== "createdAt") assert.ok(columns.has(key), key);
  }
});

test("AH 1+1 gratis without a price: kept with its text and deal, prices empty", () => {
  const [row] = archiveRows([
    plain({
      id: "ah1",
      supermarketId: "ah",
      salePrice: null,
      originalPrice: null,
      discountPercent: null,
      offerText: "1+1 gratis",
      dealKind: "free_items",
      dealMinQuantity: 2,
      itemPrice: null,
      pricePerUnit: null,
      pricePerUnitOf: null,
    }),
  ]);
  assert.equal(row.salePrice, null);
  assert.equal(row.itemPrice, null);
  assert.equal(row.offerText, "1+1 gratis");
  assert.equal(row.dealKind, "free_items");
  assert.equal(row.dealMinQuantity, 2);
});

test("a multi-buy keeps its set price and its price per item apart", () => {
  const [row] = archiveRows([
    plain({ offerText: "2 voor 5,00", salePrice: D("5.00"), dealKind: "multi_buy", dealMinQuantity: 2, itemPrice: D("2.50") }),
  ]);
  assert.ok(D("5.00").equals(row.salePrice as Prisma.Decimal));
  assert.ok(D("2.50").equals(row.itemPrice as Prisma.Decimal));
  assert.equal(row.dealMinQuantity, 2);
});

test("a three-week Gall & Gall offer keeps its whole planned run", () => {
  const [row] = archiveRows([
    plain({
      id: "gall1",
      supermarketId: "gall",
      validFrom: new Date("2026-11-30T00:00:00Z"),
      validUntil: new Date("2026-12-20T23:59:59Z"),
      createdAt: new Date("2026-11-29T05:00:00Z"),
    }),
  ]);
  assert.deepEqual(row.validFrom, new Date("2026-11-30T00:00:00Z"));
  assert.deepEqual(row.validUntil, new Date("2026-12-20T23:59:59Z"));
  assert.deepEqual(row.firstSeenAt, new Date("2026-11-29T05:00:00Z"));
});

test("an AH group deal keeps both ends of its price range", () => {
  const [row] = archiveRows([
    plain({
      salePrice: D("2.59"),
      salePriceMax: D("5.25"),
      originalPrice: D("3.59"),
      originalPriceMax: D("6.25"),
      itemPrice: null,
      pricePerUnit: null,
    }),
  ]);
  assert.ok(D("5.25").equals(row.salePriceMax as Prisma.Decimal));
  assert.ok(D("6.25").equals(row.originalPriceMax as Prisma.Decimal));
});

test("two offers on one product from the same day both stay (per blik, per pak)", () => {
  const start = new Date("2026-12-15T00:00:00Z");
  const rows = archiveRows([
    plain({ id: "blik", supermarketId: "hoogvliet", validFrom: start, salePrice: D("1.19"), offerText: "per blik" }),
    plain({ id: "pak", supermarketId: "hoogvliet", validFrom: start, salePrice: D("7.14"), offerText: "per pak" }),
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["blik", "pak"]);
});

test("many offers: one row each, in order, with the longest texts untouched", () => {
  const long = "Gall & Gall Selection Château Haut-Bergey Pessac-Léognan Grand Cru Classé 2019, 6 flessen à 75 cl";
  const offers = Array.from({ length: 300 }, (_, i) => plain({ id: `o${i}`, productId: `p${i}`, offerText: i === 299 ? long : `nr ${i}` }));
  const rows = archiveRows(offers);
  assert.equal(rows.length, 300);
  assert.deepEqual(rows.map((r) => r.id), offers.map((o) => o.id));
  assert.equal(rows[299].offerText, long);
});
