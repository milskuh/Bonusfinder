// Unit tests for the offer ingestion planner. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOfferPlan, isoWeekKey, type ExistingOffer, type OfferWrite } from "./offer-plan";
import { dealKey } from "./size-change";

// Two adjacent weekly ads. WK31 is the current week; WK32 is next week's ad, which
// a source may publish (with a future validFrom) before the current one ends.
const WK31 = { validFrom: new Date("2026-07-27"), validUntil: new Date("2026-08-02") };
const WK32 = { validFrom: new Date("2026-08-03"), validUntil: new Date("2026-08-09") };
// "Now" sits inside WK31, so WK31 offers are observed and WK32 offers are future.
const NOW = new Date("2026-07-30");

/** Terse OfferWrite builder — only price varies across most cases (defaults WK31). */
function write(productId: string, salePrice: number | null, win = WK31): OfferWrite {
  return {
    productId,
    data: {
      salePrice,
      originalPrice: null,
      discountPercent: null,
      offerText: null,
      pricePerUnit: null,
      pricePerUnitOf: null,
      storeCategory: null,
      url: null,
      dealKind: null,
      dealMinQuantity: null,
      itemPrice: null,
      ...win,
    },
  };
}

/** Terse ExistingOffer builder (defaults to the current week). */
function existing(
  id: string,
  productId: string,
  salePrice: number | null,
  validFrom = WK31.validFrom,
  originalPrice: number | null = null,
): ExistingOffer {
  return { id, productId, salePrice, originalPrice, validFrom };
}

/** An OfferWrite that also carries the store's "was" price. */
function writeWas(productId: string, salePrice: number | null, was: number, win = WK31): OfferWrite {
  const w = write(productId, salePrice, win);
  return { ...w, data: { ...w.data, originalPrice: was } };
}

/** A sale-price history point; write() leaves the deal fields empty. */
function pt(productId: string, price: number) {
  return { productId, price, dealKind: null, dealMinQuantity: null, itemPrice: null };
}

test("a history point carries the deal it was the price of", () => {
  const w = write("p1", 5);
  const plan = buildOfferPlan(
    [],
    [{ ...w, data: { ...w.data, offerText: "2 voor 5,00", dealKind: "multi_buy", dealMinQuantity: 2, itemPrice: 2.5 } }],
    NOW,
  );

  assert.deepEqual(plan.history, [
    { productId: "p1", price: 5, dealKind: "multi_buy", dealMinQuantity: 2, itemPrice: 2.5 },
  ]);
});

test("first ever scrape: everything is a create, with a history point per priced offer", () => {
  const plan = buildOfferPlan([], [write("p1", 1.99), write("p2", null)], NOW);

  assert.equal(plan.updates.length, 0);
  assert.deepEqual(
    plan.creates.map((c) => c.productId),
    ["p1", "p2"],
  );
  // p2 has no price, so no history point for it.
  assert.deepEqual(plan.history, [pt("p1", 1.99)]);
});

test("re-scraping the same offer updates the existing row in place — no duplicate insert", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.99)], [write("p1", 1.99)], NOW);

  assert.deepEqual(plan.creates, []);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].id, "o1");
  // Same price -> no new history point (avoids piling up identical points daily).
  assert.deepEqual(plan.history, []);
});

test("a price change on an existing offer updates in place and records the new price", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.99)], [write("p1", 1.49)], NOW);

  assert.equal(plan.updates[0].id, "o1");
  assert.deepEqual(plan.history, [pt("p1", 1.49)]);
});

test("a sub-cent price difference is treated as unchanged", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.99)], [write("p1", 1.991)], NOW);

  assert.equal(plan.updates.length, 1);
  assert.deepEqual(plan.history, []);
});

test("gaining a price where there was none is recorded", () => {
  const plan = buildOfferPlan([existing("o1", "p1", null)], [write("p1", 2.5)], NOW);

  assert.deepEqual(plan.history, [pt("p1", 2.5)]);
});

test("an active offer that dropped out of the ad is left untouched (no update, no delete)", () => {
  // p1 is still on offer, p2 was active last week but is gone from this scrape.
  const plan = buildOfferPlan(
    [existing("o1", "p1", 1.99), existing("o2", "p2", 0.99)],
    [write("p1", 1.99)],
    NOW,
  );

  // Only p1 is updated; nothing references o2 — the planner never deletes, so o2
  // survives until it is pruned for being past its validUntil (in persist.ts).
  assert.deepEqual(
    plan.updates.map((u) => u.id),
    ["o1"],
  );
  assert.deepEqual(plan.creates, []);
});

test("mix of continuing and brand-new offers", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.99)], [write("p1", 1.99), write("p2", 3.49)], NOW);

  assert.deepEqual(
    plan.updates.map((u) => u.id),
    ["o1"],
  );
  assert.deepEqual(
    plan.creates.map((c) => c.productId),
    ["p2"],
  );
});

test("two concurrent offers for one product consume both existing rows one-to-one", () => {
  const plan = buildOfferPlan(
    [existing("o1", "p1", 1.99), existing("o2", "p1", 2.49)],
    [write("p1", 1.99), write("p1", 2.49)],
    NOW,
  );

  // Both map onto existing rows — no accumulation of duplicates across runs.
  assert.deepEqual(
    plan.updates.map((u) => u.id),
    ["o1", "o2"],
  );
  assert.deepEqual(plan.creates, []);
});

test("more scraped offers than existing rows for a product: overflow becomes a create", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.99)], [write("p1", 1.99), write("p1", 2.49)], NOW);

  assert.deepEqual(
    plan.updates.map((u) => u.id),
    ["o1"],
  );
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].data.salePrice, 2.49);
});

// --- Period scoping: this week vs. next week coexist -------------------------

test("isoWeekKey groups by ISO-8601 week and handles the year boundary", () => {
  assert.equal(isoWeekKey(new Date("2026-07-27")), "2026-W31"); // Mon of wk31
  assert.equal(isoWeekKey(new Date("2026-08-02")), "2026-W31"); // Sun of wk31
  assert.equal(isoWeekKey(new Date("2026-08-03")), "2026-W32"); // Mon of wk32
  assert.equal(isoWeekKey(new Date("2026-01-01")), "2026-W01"); // Thu → week 1
  assert.equal(isoWeekKey(new Date("2025-12-29")), "2026-W01"); // Mon rolls into 2026
});

/** Run `fn` with the process in another time zone, like the UTC runner on GitHub Actions. */
function inTimeZone(tz: string, fn: () => void) {
  const saved = process.env.TZ;
  try {
    process.env.TZ = tz;
    fn();
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
}

test("isoWeekKey reads the Dutch calendar day, whatever the machine's time zone", () => {
  for (const tz of ["UTC", "Europe/Amsterdam", "America/New_York", "Asia/Tokyo"]) {
    inTimeZone(tz, () => {
      // Monday 7 December 2026, 00:00 in the Netherlands = Sunday 23:00 UTC.
      assert.equal(isoWeekKey(new Date("2026-12-06T23:00:00Z")), "2026-W50", tz);
      // The same Monday stored as UTC midnight (rows written before the AH fix).
      assert.equal(isoWeekKey(new Date("2026-12-07T00:00:00Z")), "2026-W50", tz);
      // Sunday 23:59:59 in the Netherlands is still the week before.
      assert.equal(isoWeekKey(new Date("2026-12-06T22:59:59Z")), "2026-W49", tz);
      // Summer time: Monday 3 August 2026, 00:00 in the Netherlands = Sunday 22:00 UTC.
      assert.equal(isoWeekKey(new Date("2026-08-02T22:00:00Z")), "2026-W32", tz);
    });
  }
});

test("an offer re-scraped with Dutch-midnight dates updates the row stored with UTC midnight", () => {
  // Regression: after the Albert Heijn date fix the scrape on the UTC runner wrote
  // validFrom 2026-12-06T23:00Z for an offer already stored as 2026-12-07T00:00Z.
  // The week keys differed (W49 vs W50), so a second row was inserted.
  const now = new Date("2026-12-09T12:00:00Z");
  inTimeZone("UTC", () => {
    const plan = buildOfferPlan(
      [existing("o1", "p1", 3.0, new Date("2026-12-07T00:00:00Z"))],
      [
        write("p1", 3.0, {
          validFrom: new Date("2026-12-06T23:00:00Z"),
          validUntil: new Date("2026-12-13T22:59:59Z"),
        }),
      ],
      now,
    );
    assert.deepEqual(
      plan.updates.map((u) => u.id),
      ["o1"],
    );
    assert.deepEqual(plan.creates, []);
  });
});

test("a next-week offer for a product with a current-week row is a create, not an update", () => {
  // Same product, different ISO week → the current-week row is NOT overwritten.
  const plan = buildOfferPlan([existing("o1", "p1", 1.99)], [write("p1", 2.49, WK32)], NOW);

  assert.deepEqual(plan.updates, []);
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].data.salePrice, 2.49);
  // Future-dated (validFrom > now) → not an observed price → no history.
  assert.deepEqual(plan.history, []);
});

test("re-scraping only the current week leaves an already-stored next-week row untouched", () => {
  const plan = buildOfferPlan(
    [existing("o1", "p1", 1.99), existing("o2", "p1", 2.49, WK32.validFrom)],
    [write("p1", 1.79)],
    NOW,
  );

  // o1 (current week) updated; o2 (next week) has no matching write → left alone.
  assert.deepEqual(
    plan.updates.map((u) => u.id),
    ["o1"],
  );
  assert.deepEqual(plan.creates, []);
  assert.deepEqual(plan.history, [pt("p1", 1.79)]);
});

test("scraping both weeks at once: current updates in place, next week inserts, history only for the started week", () => {
  const plan = buildOfferPlan(
    [existing("o1", "p1", 1.99)],
    [write("p1", 1.49), write("p1", 3.0, WK32)],
    NOW,
  );

  assert.deepEqual(
    plan.updates.map((u) => u.id),
    ["o1"],
  );
  assert.deepEqual(
    plan.creates.map((c) => c.data.validFrom),
    [WK32.validFrom],
  );
  // Current-week price changed (1.99 → 1.49) → one point; next week is future → none.
  assert.deepEqual(plan.history, [pt("p1", 1.49)]);
});

test("a brand-new future-dated offer records no price history", () => {
  const plan = buildOfferPlan([], [write("p1", 2.5, WK32)], NOW);

  assert.equal(plan.creates.length, 1);
  assert.deepEqual(plan.history, []);
});

// Regular prices: the "was" price a store prints next to its deal is recorded as a
// PriceHistory point with isOffer = false, on the same first-sighting-or-change rule.

test("a new offer with a 'was' price records a regular-price point next to the sale point", () => {
  const plan = buildOfferPlan([], [writeWas("p1", 1.49, 1.99), write("p2", 2.5)], NOW);

  assert.deepEqual(plan.history, [
    pt("p1", 1.49),
    pt("p2", 2.5),
  ]);
  // p2 showed no "was" price, so it adds no regular point.
  assert.deepEqual(plan.regular, [{ productId: "p1", price: 1.99 }]);
});

test("re-scraping the same 'was' price adds no regular point", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.49, WK31.validFrom, 1.99)], [writeWas("p1", 1.49, 1.99)], NOW);

  assert.deepEqual(plan.history, []);
  assert.deepEqual(plan.regular, []);
});

test("a changed 'was' price is recorded even when the sale price stayed the same", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.49, WK31.validFrom, 1.99)], [writeWas("p1", 1.49, 2.19)], NOW);

  assert.deepEqual(plan.history, []);
  assert.deepEqual(plan.regular, [{ productId: "p1", price: 2.19 }]);
});

test("a 'was' price appearing on a row that had none is recorded", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.49)], [writeWas("p1", 1.49, 1.99)], NOW);

  assert.deepEqual(plan.regular, [{ productId: "p1", price: 1.99 }]);
});

test("a 'was' price that disappears records nothing (no price is not a price)", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 1.49, WK31.validFrom, 1.99)], [write("p1", 1.49)], NOW);

  assert.deepEqual(plan.regular, []);
});

test("a next-week offer's 'was' price is not recorded until its week starts", () => {
  const plan = buildOfferPlan([], [writeWas("p1", 1.49, 1.99, WK32)], NOW);

  assert.deepEqual(plan.history, []);
  assert.deepEqual(plan.regular, []);
});

// --- A deal that moved to another product -----------------------------------

/** An offer with its deal key (size-change.ts dealKey in persist.ts). */
const withDeal = <T extends OfferWrite | ExistingOffer>(o: T, deal: string): T => ({ ...o, deal });

test("two deals stored on one product: each write takes its own row, not the first one", () => {
  // Hoogvliet, week 50 of 2026: "Coca-Cola" bottle 0,99 and "Coca-Cola" pack of
  // four 3,96 were both stored on product p (the pack's size was one bottle's).
  // Now the pack is 2 l and lands on its own product q.
  const plan = buildOfferPlan(
    [withDeal(existing("pack", "p", 3.96), "cola::3.96"), withDeal(existing("bottle", "p", 0.99), "cola::0.99")],
    [withDeal(write("p", 0.99), "cola::0.99"), withDeal(write("q", 3.96), "cola::3.96")],
    NOW,
  );

  assert.deepEqual(
    plan.updates.map((u) => [u.id, u.productId, u.data.salePrice]),
    [
      ["bottle", undefined, 0.99],
      ["pack", "q", 3.96],
    ],
  );
  assert.deepEqual(plan.creates, []);
});

test("a deal that moved to a product with no row this week takes its old row along", () => {
  // DekaMarkt, 12 December 2026: "Coca-cola of Fanta 12-pack 8,49" went from the
  // one-can product (0,33 l) to the 12-can one (3,96 l); the old row stayed live
  // at 25,73 per litre next to the new one at 2,14.
  const w = withDeal(write("twelve-cans", 8.49), "cola fanta::8.49");
  const plan = buildOfferPlan(
    [withDeal(existing("old", "one-can", 8.49), "cola fanta::8.49")],
    [{ ...w, data: { ...w.data, pricePerUnit: 2.1439, pricePerUnitOf: "l" } }],
    NOW,
  );

  assert.equal(plan.creates.length, 0);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].id, "old");
  assert.equal(plan.updates[0].productId, "twelve-cans");
  assert.equal(plan.updates[0].data.pricePerUnit, 2.1439);
  // The row is new to its product: the price is a first sighting there.
  assert.deepEqual(plan.history, [pt("twelve-cans", 8.49)]);
});

test("a moved deal is only matched one to one", () => {
  // Two left-over rows with the same deal: no telling which one moved.
  const twoOld = buildOfferPlan(
    [withDeal(existing("o1", "p1", 2), "d"), withDeal(existing("o2", "p2", 2), "d")],
    [withDeal(write("q", 2), "d")],
    NOW,
  );
  assert.deepEqual(twoOld.updates, []);
  assert.equal(twoOld.creates.length, 1);

  // Two new offers with the same deal: the same.
  const twoNew = buildOfferPlan(
    [withDeal(existing("o1", "p1", 2), "d")],
    [withDeal(write("q1", 2), "d"), withDeal(write("q2", 2), "d")],
    NOW,
  );
  assert.deepEqual(twoNew.updates, []);
  assert.equal(twoNew.creates.length, 2);
});

test("a row still matched by its product never moves", () => {
  const plan = buildOfferPlan(
    [withDeal(existing("o1", "p1", 2), "d")],
    [withDeal(write("p1", 2), "d"), withDeal(write("q", 2), "d")],
    NOW,
  );

  assert.deepEqual(plan.updates.map((u) => [u.id, u.productId]), [["o1", undefined]]);
  assert.deepEqual(plan.creates.map((c) => c.productId), ["q"]);
});

test("a moved deal stays within its weekly ad", () => {
  const plan = buildOfferPlan(
    [withDeal(existing("o1", "p1", 2, WK31.validFrom), "d")],
    [withDeal(write("q", 2, WK32), "d")],
    NOW,
  );

  assert.deepEqual(plan.updates, []);
  assert.equal(plan.creates.length, 1);
});

test("offers without a deal key are matched by product only, as before", () => {
  const plan = buildOfferPlan([existing("o1", "p1", 2)], [write("q", 2)], NOW);

  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.creates.map((c) => c.productId), ["q"]);
});

test("dealKey: one deal across a product's name casing, not across sale prices", () => {
  const at = { brand: null, validFrom: WK31.validFrom };
  assert.equal(
    dealKey({ ...at, name: "COCA-COLA of FANTA", salePrice: 8.49 }),
    dealKey({ ...at, name: "Coca-cola of Fanta", salePrice: 8.49 }),
  );
  assert.notEqual(
    dealKey({ ...at, name: "Coca-Cola", salePrice: 0.99 }),
    dealKey({ ...at, name: "Coca-Cola", salePrice: 3.96 }),
  );
});
