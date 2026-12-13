// Unit tests for the price-history line on the card. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { historyNote, type HistoryPoint } from "./history-note";
import { isoWeekKey } from "@/scrapers/offer-plan";
import type { DealKind } from "./deal";

// Today's deal started Monday 8 December 2026 (Dutch midnight); "now" is Thursday.
const VALID_FROM = new Date("2026-12-07T23:00:00Z");
const NOW = new Date("2026-12-10T12:00:00Z");

/** Every ISO week from `from` to `to`, minus `skip` (weeks without a scrape). */
function weeks(from = "2025-12-01", to = "2026-12-10", skip: string[] = []): Set<string> {
  const set = new Set<string>();
  for (let t = new Date(from).getTime(); t <= new Date(to).getTime(); t += 864e5) set.add(isoWeekKey(new Date(t)));
  for (const s of skip) set.delete(isoWeekKey(new Date(s)));
  return set;
}
const ALL_WEEKS = weeks();

type Deal = { dealKind: DealKind | null; dealMinQuantity: number | null; itemPrice: number | null };
const single = (price: number): Deal => ({ dealKind: "price", dealMinQuantity: 1, itemPrice: price });

/** Today's deal: one item at `price` at `store`, a branded product with a pack size. */
function current(price: number, store = "aldi", over: Partial<Deal> & { product?: object } = {}) {
  const { product, ...deal } = over;
  return {
    ...single(price),
    ...deal,
    validFrom: VALID_FROM,
    supermarketSlug: store,
    product: { name: "Chips paprika", brand: "Croky", nameBrand: null, contentAmount: "0.200", ...product },
  };
}

/** A point written before December 2026: no deal fields. */
const old = (date: string, price: number): HistoryPoint => ({
  price,
  recordedAt: new Date(date),
  dealKind: null,
  dealMinQuantity: null,
  itemPrice: null,
});

/** A point with its deal (December 2026 on); a single-item price by default. */
const withDeal = (date: string, price: number, deal: Deal = single(price)): HistoryPoint => ({
  price,
  recordedAt: new Date(date),
  ...deal,
});

test("lowest since the first point, from older points at a trusted store", () => {
  const note = historyNote(current(1.99), [old("2026-11-04T08:00Z", 2.49), old("2026-11-18T08:00Z", 2.29)], ALL_WEEKS, NOW);
  assert.deepEqual(note, { kind: "lowest", since: "2026-11-04T08:00:00.000Z" });
});

test("older points at a store where the stored price can be a set price don't count", () => {
  // PLUS stored "2 voor 5,00" as 5,00 before December 2026.
  const note = historyNote(current(1.99, "plus"), [old("2026-11-04T08:00Z", 2.49), old("2026-11-18T08:00Z", 0.99)], ALL_WEEKS, NOW);
  assert.equal(note, null);
});

test("points with their deal count at any store", () => {
  const note = historyNote(current(1.99, "plus"), [withDeal("2026-11-04T08:00Z", 2.49), withDeal("2026-11-18T08:00Z", 2.29)], ALL_WEEKS, NOW);
  assert.deepEqual(note, { kind: "lowest", since: "2026-11-04T08:00:00.000Z" });
});

test("never 'lowest' at AH or Jumbo: their deals without a price leave no point", () => {
  const points = [withDeal("2026-11-04T08:00Z", 2.49), withDeal("2026-11-18T08:00Z", 2.29)];
  assert.equal(historyNote(current(1.99, "ah"), points, ALL_WEEKS, NOW), null);
  assert.equal(historyNote(current(1.99, "jumbo"), points, ALL_WEEKS, NOW), null);
});

test("'cheaper before' works at AH: a missing point can't make it wrong", () => {
  const note = historyNote(current(1.99, "ah"), [withDeal("2026-11-04T08:00Z", 1.49)], ALL_WEEKS, NOW);
  assert.deepEqual(note, { kind: "cheaperBefore", price: "1.49", at: "2026-11-04T08:00:00.000Z" });
});

test("'cheaper before' names the lowest price, dated at its latest occurrence", () => {
  const points = [old("2026-08-12T08:00Z", 15.99), old("2026-09-16T08:00Z", 15.99), old("2026-11-04T08:00Z", 17.49)];
  const note = historyNote(current(19.99, "gall"), points, ALL_WEEKS, NOW);
  assert.deepEqual(note, { kind: "cheaperBefore", price: "15.99", at: "2026-09-16T08:00:00.000Z" });
});

test("'lowest' stops at a week without any point for the store (a scrape gap)", () => {
  const points = [old("2026-11-04T08:00Z", 2.49), old("2026-11-25T08:00Z", 2.29)];
  // Gap in the week of 12 November: only 25 November is left, under four weeks.
  assert.equal(historyNote(current(1.99), points, weeks(undefined, undefined, ["2026-11-12"]), NOW), null);
  // Gap in October: the stretch starts after it.
  const october = [old("2026-10-06T08:00Z", 2.05), ...points];
  const gap = weeks(undefined, undefined, ["2026-10-20", "2026-10-27"]);
  assert.deepEqual(historyNote(current(1.99), october, gap, NOW), { kind: "lowest", since: "2026-11-04T08:00:00.000Z" });
  // Without the gap the October point, 6 cents above today, is in the stretch.
  assert.equal(historyNote(current(1.99), october, ALL_WEEKS, NOW), null);
});

test("on an expensive bottle a difference needs to be 3% of the price", () => {
  // 24 cents on € 20,23: nothing. 61 cents: a line.
  assert.equal(historyNote(current(20.23, "gall"), [old("2026-09-21T08:00Z", 19.99)], ALL_WEEKS, NOW), null);
  assert.deepEqual(historyNote(current(20.23, "gall"), [old("2026-09-21T08:00Z", 19.62)], ALL_WEEKS, NOW), {
    kind: "cheaperBefore",
    price: "19.62",
    at: "2026-09-21T08:00:00.000Z",
  });
});

test("the stretch starts after a deal that can't be compared (a multi-buy)", () => {
  const points = [
    withDeal("2026-10-01T08:00Z", 2.49),
    withDeal("2026-10-20T08:00Z", 3, { dealKind: "multi_buy", dealMinQuantity: 2, itemPrice: 1.5 }),
    withDeal("2026-11-05T08:00Z", 2.29),
  ];
  const note = historyNote(current(1.99, "plus"), points, ALL_WEEKS, NOW);
  assert.deepEqual(note, { kind: "lowest", since: "2026-11-05T08:00:00.000Z" });
});

test("'lowest' needs a stretch of at least four weeks", () => {
  assert.equal(historyNote(current(1.99), [old("2026-11-24T08:00Z", 2.49)], ALL_WEEKS, NOW), null);
});

test("a difference under 10 cents says nothing either way", () => {
  assert.equal(historyNote(current(1.99), [old("2026-10-01T08:00Z", 2.05)], ALL_WEEKS, NOW), null);
  assert.equal(historyNote(current(1.99), [old("2026-10-01T08:00Z", 1.92)], ALL_WEEKS, NOW), null);
});

test("an equal earlier price is not 'lowest'", () => {
  const points = [old("2026-10-01T08:00Z", 2.49), old("2026-11-10T08:00Z", 1.99)];
  assert.equal(historyNote(current(1.99), points, ALL_WEEKS, NOW), null);
});

test("today's deal must be one item at one price", () => {
  const points = [old("2026-10-01T08:00Z", 2.49)];
  const multi = { dealKind: "multi_buy" as const, dealMinQuantity: 2, itemPrice: 1.5 };
  assert.equal(historyNote(current(1.5, "aldi", multi), points, ALL_WEEKS, NOW), null);
  assert.equal(historyNote(current(1.99, "aldi", { dealKind: "from_price" }), points, ALL_WEEKS, NOW), null);
  assert.equal(historyNote(current(1.99, "aldi", { dealKind: null, dealMinQuantity: null, itemPrice: null }), points, ALL_WEEKS, NOW), null);
});

test("the product needs a brand and a pack size, and a label is not a product", () => {
  const points = [old("2026-10-01T08:00Z", 2.49)];
  assert.equal(historyNote(current(1.99, "aldi", { product: { brand: null } }), points, ALL_WEEKS, NOW), null);
  assert.equal(historyNote(current(1.99, "aldi", { product: { contentAmount: null } }), points, ALL_WEEKS, NOW), null);
  assert.equal(historyNote(current(1.99, "aldi", { product: { name: "OP=OP" } }), points, ALL_WEEKS, NOW), null);
  // The brand read from the name counts (Product.brand was empty at AH and PLUS).
  const named = current(1.99, "aldi", { product: { brand: null, nameBrand: "Croky" } });
  assert.deepEqual(historyNote(named, points, ALL_WEEKS, NOW), { kind: "lowest", since: "2026-10-01T08:00:00.000Z" });
});

test("points from today's deal on, and points older than a year, are ignored", () => {
  assert.equal(historyNote(current(1.99), [old("2026-12-09T08:00Z", 1.49)], ALL_WEEKS, NOW), null);
  assert.equal(historyNote(current(1.99), [old("2025-11-20T08:00Z", 1.49)], ALL_WEEKS, NOW), null);
});

test("a price per weight or a 'vanaf' price never counts as a lower price", () => {
  const points = [
    withDeal("2026-11-04T08:00Z", 0.99, { dealKind: "weight_price", dealMinQuantity: 1, itemPrice: null }),
    withDeal("2026-11-11T08:00Z", 0.89, { dealKind: "from_price", dealMinQuantity: 1, itemPrice: 0.89 }),
  ];
  assert.equal(historyNote(current(1.99, "dekamarkt"), points, ALL_WEEKS, NOW), null);
});
