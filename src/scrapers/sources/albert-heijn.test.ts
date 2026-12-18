// Unit tests for the Albert Heijn scraper. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SizeMemo } from "../size-memo";
import {
  asDate,
  groupPrices,
  parseBonusGroup,
  parseBonusProduct,
  segmentSize,
  sizeForName,
  sizeStep,
  wantsGroupPrices,
  withGroupPrices,
  type BonusGroup,
  type BonusProduct,
} from "./albert-heijn";

const iso = (d: Date | null) => d?.toISOString() ?? null;

// --- asDate: Dutch calendar days, not machine-local or UTC ones ------------

test("asDate: winter (CET, UTC+1) start and end of day", () => {
  assert.equal(iso(asDate("2026-12-07")), "2026-12-06T23:00:00.000Z"); // Mon 00:00 NL
  assert.equal(iso(asDate("2026-12-13", true)), "2026-12-13T22:59:59.000Z"); // Sun 23:59:59 NL
  assert.equal(iso(asDate("2027-01-01")), "2026-12-31T23:00:00.000Z"); // across the year end
});

test("asDate: summer (CEST, UTC+2) start and end of day", () => {
  assert.equal(iso(asDate("2026-07-27")), "2026-07-26T22:00:00.000Z"); // Mon 00:00 NL
  assert.equal(iso(asDate("2026-08-02", true)), "2026-08-02T21:59:59.000Z"); // Sun 23:59:59 NL
});

test("asDate: DST change days use that day's own offset", () => {
  // 2026-03-29: clocks go forward at 02:00. Midnight is still CET, 23:59:59 is CEST.
  assert.equal(iso(asDate("2026-03-29")), "2026-03-28T23:00:00.000Z");
  assert.equal(iso(asDate("2026-03-29", true)), "2026-03-29T21:59:59.000Z");
  // 2026-10-25: clocks go back at 03:00. Midnight is still CEST, 23:59:59 is CET.
  assert.equal(iso(asDate("2026-10-25")), "2026-10-24T22:00:00.000Z");
  assert.equal(iso(asDate("2026-10-25", true)), "2026-10-25T22:59:59.000Z");
});

test("asDate: a Sunday-ending offer is over once it is Monday in the Netherlands", () => {
  const end = asDate("2026-12-13", true)!; // Sunday, winter
  assert.ok(end > new Date("2026-12-13T22:30:00Z"), "still on at Sun 23:30 NL");
  assert.ok(end < new Date("2026-12-13T23:30:00Z"), "over at Mon 00:30 NL");

  const summerEnd = asDate("2026-08-02", true)!; // Sunday, summer
  assert.ok(summerEnd > new Date("2026-08-02T21:30:00Z"), "still on at Sun 23:30 NL");
  assert.ok(summerEnd < new Date("2026-08-02T22:30:00Z"), "over at Mon 00:30 NL");
});

test("asDate: result does not depend on the machine timezone", () => {
  const saved = process.env.TZ;
  try {
    for (const tz of ["UTC", "America/New_York", "Asia/Tokyo", "Europe/Amsterdam"]) {
      process.env.TZ = tz;
      assert.equal(iso(asDate("2026-12-13", true)), "2026-12-13T22:59:59.000Z", tz);
      assert.equal(iso(asDate("2026-07-27")), "2026-07-26T22:00:00.000Z", tz);
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});

test("asDate: missing or malformed input is null", () => {
  assert.equal(asDate(undefined), null);
  assert.equal(asDate(""), null);
  assert.equal(asDate("not a date"), null);
  assert.equal(asDate("2026-02-30"), null);
  assert.equal(asDate("2026-13-01", true), null);
  assert.equal(asDate("2026-12-07T10:00:00Z"), null);
});

// --- parseBonusGroup carries the Dutch window through ----------------------

test("parseBonusGroup: validity window is the Dutch Mon 00:00 → Sun 23:59:59", () => {
  const winter = parseBonusGroup({
    segmentDescription: "Alle Beemster",
    validityPeriod: { start: "2026-12-07", end: "2026-12-13" },
  })!;
  assert.equal(iso(winter.validFrom), "2026-12-06T23:00:00.000Z");
  assert.equal(iso(winter.validUntil), "2026-12-13T22:59:59.000Z");

  // Falls back to bonusStartDate / bonusEndDate when there's no validityPeriod.
  const summer = parseBonusGroup({
    segmentDescription: "Alle Beemster",
    bonusStartDate: "2026-07-27",
    bonusEndDate: "2026-08-02",
  })!;
  assert.equal(iso(summer.validFrom), "2026-07-26T22:00:00.000Z");
  assert.equal(iso(summer.validUntil), "2026-08-02T21:59:59.000Z");
});

// --- Single-product deals (section `product` entries, 16 Dec 2026) ---------

const product = (p: Partial<BonusProduct>): BonusProduct => ({
  webshopId: 1,
  title: "AH Rundergehakt 500 gram",
  isBonus: true,
  bonusStartDate: "2026-12-14",
  bonusEndDate: "2026-12-20",
  images: [{ width: 800, url: "https://static.ah.nl/x.webp" }],
  ...p,
});

test("parseBonusProduct: one item at a bonus price gets the regular price and the price per kg", () => {
  const offer = parseBonusProduct(
    product({
      bonusMechanism: "VOOR 4.49",
      discountLabels: [{ code: "DISCOUNT_FIXED_PRICE", price: 4.49 }],
      priceBeforeBonus: 5.29,
      currentPrice: 4.49,
      unitPriceDescription: "normale prijs per kg €10.58",
    }),
    "Vlees",
  )!;
  assert.equal(offer.salePrice, 4.49);
  assert.equal(offer.originalPrice, 5.29);
  assert.equal(offer.discountPercent, 15);
  assert.equal(offer.contentAmount, 0.5);
  assert.equal(offer.contentUnit, "kg");
  assert.equal(offer.deepLink, "https://www.ah.nl/producten/product/wi1");
  assert.equal(offer.storeCategory, "Vlees");
});

test("parseBonusProduct: AH's stated percentage wins", () => {
  const offer = parseBonusProduct(
    product({
      title: "Online only: AH Lychees net 300 gram",
      bonusMechanism: "40% korting",
      discountLabels: [{ code: "DISCOUNT_PERCENTAGE", percentage: 40 }],
      priceBeforeBonus: 3.99,
      currentPrice: 2.39,
    }),
    null,
  )!;
  assert.equal(offer.originalPrice, 3.99);
  assert.equal(offer.discountPercent, 40);
});

test("parseBonusProduct: a weight deal is the price per 100 gram, without the pack's regular price", () => {
  const offer = parseBonusProduct(
    product({
      title: "AH Varkenshaas 2 stuks",
      bonusMechanism: "100 GRAM VOOR 0.99",
      discountLabels: [{ code: "DISCOUNT_WEIGHT", count: 100, unit: "GRAM", price: 0.99 }],
      priceBeforeBonus: 6.49,
      currentPrice: 0.99,
      unitPriceDescription: "normale prijs per kg €13.52",
    }),
    "Vlees",
  )!;
  assert.equal(offer.salePrice, 0.99);
  assert.equal(offer.originalPrice, null);
  assert.equal(offer.contentAmount, 0.1);
  assert.equal(offer.contentUnit, "kg");
});

test("parseBonusProduct: free items carry no price, like a group; 'Online' is dropped from the text", () => {
  const offer = parseBonusProduct(
    product({
      title: "Red Bull juneberry",
      bonusMechanism: "Online 1+1 gratis",
      discountLabels: [{ code: "DISCOUNT_X_PLUS_Y_FREE", count: 1 }],
      priceBeforeBonus: 37.38,
      currentPrice: 18.69,
    }),
    null,
  )!;
  assert.equal(offer.salePrice, null);
  assert.equal(offer.originalPrice, null);
  assert.equal(offer.offerText, "1+1 gratis");
});

test("Feestfavoriet (regular price, isBonus false) is not a deal, as a product or a group", () => {
  assert.equal(
    parseBonusProduct(
      product({
        title: "AH Excellent zoete stoofpeertjes",
        bonusMechanism: "Feestfavoriet",
        discountLabels: [{ code: "DISCOUNT_FESTIVE_FAVOURITE" }],
        priceBeforeBonus: 3.29,
        isBonus: false,
      }),
      null,
    ),
    null,
  );
  assert.equal(
    parseBonusGroup({
      segmentDescription: "AH Excellent luxe ragout",
      discountDescription: "Feestfavoriet",
      discountLabels: [{ code: "DISCOUNT_FESTIVE_FAVOURITE" }],
    }),
    null,
  );
});

// --- groupPrices: a group's prices, from its products ----------------------

// AH "1 euro korting" on six kinds of chicken, 17 December 2026 (segment 825489).
const chicken: BonusGroup = {
  segmentId: 825489,
  segmentDescription: "AH Scharrelkipkluifjes, -hapjes of -vleugels",
  discountDescription: "1 EURO KORTING",
  category: "Vlees",
  discountLabels: [{ code: "DISCOUNT_AMOUNT" }],
  validityPeriod: { start: "2026-12-14", end: "2026-12-20" },
};
const chickenProducts: BonusProduct[] = (
  [
    [531884, "AH Scharrel kipkluifjes gemarineerd", 3.89, 2.89, "normale prijs per kg €7.78"],
    [531882, "AH Scharrel kipborrelhapjes gemarineerd", 6.25, 5.25, "normale prijs per kg €6.94"],
    [531883, "AH Scharrel kipkluifjes", 3.99, 2.99, "normale prijs per kg €7.98"],
    [531881, "AH Scharrel kipborrelhapjes", 6.2, 5.2, "normale prijs per kg €6.89"],
    [531859, "AH Scharrel kippenvleugels", 3.65, 2.65, "normale prijs per kg €6.89"],
    [619344, "AH Scharrel chickenwings pikant", 3.59, 2.59, "normale prijs per kg €7.18"],
  ] as const
).map(([webshopId, title, was, now, unit]) => ({
  webshopId,
  title,
  priceBeforeBonus: was,
  currentPrice: now,
  unitPriceDescription: unit,
  isBonus: true,
  discountLabels: [{ code: "DISCOUNT_AMOUNT" }],
}));

test("groupPrices: a euro-off group gets the range of bonus and regular prices", () => {
  const prices = groupPrices(chicken, chickenProducts)!;
  assert.equal(prices.salePrice, 2.59);
  assert.equal(prices.salePriceMax, 5.25);
  assert.equal(prices.originalPrice, 3.59);
  assert.equal(prices.originalPriceMax, 6.25);
  // 1 euro off 6,25 is 16%, off 3,59 28%: the smallest, never overstated.
  assert.equal(prices.discountPercent, 16);
  // Several products: no one product page or pack size.
  assert.equal(prices.deepLink, null);
  assert.equal(prices.contentAmount, null);

  const offer = withGroupPrices(parseBonusGroup(chicken)!, prices);
  assert.equal(offer.salePrice, 2.59);
  assert.equal(offer.salePriceMax, 5.25);
  assert.equal(offer.originalPrice, 3.59);
  assert.equal(offer.originalPriceMax, 6.25);
  assert.equal(offer.discountPercent, 16);
  assert.equal(offer.offerText, "1 EURO KORTING");
});

test("groupPrices: a percentage group keeps AH's own percentage", () => {
  const melons: BonusGroup = {
    segmentId: 1,
    segmentDescription: "Alle AH Meloenen",
    discountLabels: [{ code: "DISCOUNT_PERCENTAGE", percentage: 30 }],
  };
  const prices = groupPrices(melons, [
    { webshopId: 1, priceBeforeBonus: 2.99, currentPrice: 2.09 },
    { webshopId: 2, priceBeforeBonus: 3.99, currentPrice: 2.79 },
  ])!;
  assert.equal(prices.discountPercent, 30);
  assert.equal(prices.salePrice, 2.09);
  assert.equal(prices.salePriceMax, 2.79);
});

test("groupPrices: one bonus price over several regular prices is one price, was a range", () => {
  const croky: BonusGroup = {
    segmentId: 2,
    segmentDescription: "Alle Croky*",
    discountLabels: [{ code: "DISCOUNT_FIXED_PRICE", price: 1.49 }],
  };
  const prices = groupPrices(croky, [
    { webshopId: 1, priceBeforeBonus: 1.59, currentPrice: 1.49 },
    { webshopId: 2, priceBeforeBonus: 2.39, currentPrice: 1.49 },
  ])!;
  assert.equal(prices.salePrice, 1.49);
  assert.equal(prices.salePriceMax, null);
  assert.equal(prices.originalPrice, 1.59);
  assert.equal(prices.originalPriceMax, 2.39);
  assert.equal(prices.discountPercent, 6); // 1,49 against 1,59
});

test("groupPrices: one product gets its page and pack size, as a single-product deal", () => {
  const pumpkin: BonusGroup = {
    segmentId: 3,
    segmentDescription: "AH Biologisch flespompoen",
    discountLabels: [{ code: "DISCOUNT_PERCENTAGE", percentage: 30 }],
  };
  const prices = groupPrices(pumpkin, [
    { webshopId: 123, priceBeforeBonus: 2.98, currentPrice: 2.09, unitPriceDescription: "normale prijs per kg €2.98" },
  ])!;
  assert.equal(prices.salePriceMax, null);
  assert.equal(prices.originalPriceMax, null);
  assert.equal(prices.deepLink, "https://www.ah.nl/producten/product/wi123");
  assert.equal(prices.contentAmount, 1);
  assert.equal(prices.contentUnit, "kg");
});

test("groupPrices: products without a real discount are left out; none left is null", () => {
  const group: BonusGroup = { segmentId: 4, segmentDescription: "X", discountLabels: [{ code: "DISCOUNT_AMOUNT" }] };
  const prices = groupPrices(group, [
    { webshopId: 1, priceBeforeBonus: 3.99, currentPrice: 2.99 },
    { webshopId: 2, priceBeforeBonus: 9.99, currentPrice: 9.99 }, // no discount
    { webshopId: 3, priceBeforeBonus: 5.0, currentPrice: 4.0, isBonus: false },
    { webshopId: 4, priceBeforeBonus: null, currentPrice: 1.0 },
  ])!;
  assert.equal(prices.salePrice, 2.99);
  assert.equal(prices.salePriceMax, null);
  assert.equal(groupPrices(group, []), null);
  assert.equal(groupPrices(group, [{ webshopId: 2, priceBeforeBonus: 9.99, currentPrice: 9.99 }]), null);
});

test("groupPrices: sets, free items and half price get no price per product", () => {
  for (const code of ["DISCOUNT_X_FOR_Y", "DISCOUNT_ONE_FREE", "DISCOUNT_X_PLUS_Y_FREE", "DISCOUNT_ONE_HALF_PRICE"]) {
    const group: BonusGroup = { segmentId: 5, segmentDescription: "X", discountLabels: [{ code }] };
    assert.equal(wantsGroupPrices(group), false, code);
    assert.equal(groupPrices(group, [{ webshopId: 1, priceBeforeBonus: 3.99, currentPrice: 2.99 }]), null, code);
  }
  assert.equal(wantsGroupPrices(chicken), true);
  assert.equal(wantsGroupPrices({ ...chicken, segmentId: undefined }), false);
});

// --- Pack size from AH's own labels (salesUnitSize) -------------------------
// Real deals of 18 December 2026, trimmed (fixtures/ah-size.json).

interface SizeFixture {
  group: BonusGroup;
  products: BonusProduct[];
}
const sizeFixtures = JSON.parse(readFileSync(join(__dirname, "fixtures", "ah-size.json"), "utf8")) as Record<
  "oneSize" | "mixedSizes" | "multipack" | "noSize",
  SizeFixture
>;

test("segmentSize: every product 500 g is a 500 g deal", () => {
  const { products } = sizeFixtures.oneSize; // Alle AH Stamppotten, 7 products
  assert.deepEqual(segmentSize(products), { contentAmount: 0.5, contentUnit: "kg" });
});

test("segmentSize: 500 g, 900 g and ca. 530 g is no one size", () => {
  assert.equal(segmentSize(sizeFixtures.mixedSizes.products), null);
});

test("segmentSize: a 4-pack of 1,5 l is 6 l", () => {
  assert.deepEqual(segmentSize(sizeFixtures.multipack.products), { contentAmount: 6, contentUnit: "l" });
});

test("segmentSize: persons and minutes are no pack size", () => {
  assert.equal(segmentSize(sizeFixtures.noSize.products), null); // "2-3 pers|15 min"
});

test("segmentSize: a product not on bonus doesn't count; none at all is null", () => {
  const { products } = sizeFixtures.oneSize;
  assert.deepEqual(segmentSize([...products, { title: "x", salesUnitSize: "1 kg", isBonus: false }]), {
    contentAmount: 0.5,
    contentUnit: "kg",
  });
  assert.equal(segmentSize([]), null);
});

test("groupPrices: the group's size comes from AH's labels, not from prices", () => {
  const { group, products } = sizeFixtures.multipack; // 50% korting, 3 priced products
  const prices = groupPrices(group, products)!;
  assert.equal(prices.contentAmount, 6);
  assert.equal(prices.contentUnit, "l");
  // A name that already states the same size keeps it: the same match key.
  const { group: stamp, products: stampProducts } = sizeFixtures.oneSize;
  const stampPrices = groupPrices(stamp, stampProducts)!;
  assert.equal(stampPrices.contentAmount, 0.5);
});

test("sizeForName: a name with another size keeps its own (no new match key)", () => {
  const size = { contentAmount: 0.5, contentUnit: "kg" as const };
  assert.deepEqual(sizeForName("Alle AH Stamppotten", size), size);
  assert.deepEqual(sizeForName("Alle AH Stamppotten 2-vaks-maaltijden 500 gram", size), size);
  assert.equal(sizeForName("Alle AH Stamppotten 2-vaks-maaltijden 450 gram", size), null);
  assert.equal(sizeForName("Alle AH Stamppotten", null), null);
});

test("sizeStep: ask only for a deal without a size the memo doesn't know", () => {
  const offer = parseBonusGroup(sizeFixtures.mixedSizes.group)!;
  const memo = new SizeMemo("ah");
  assert.deepEqual(sizeStep(offer, memo), { ask: true });
  assert.deepEqual(sizeStep(offer, undefined), { ask: true });

  // A size from the name or from prices: nothing to ask.
  const named = parseBonusGroup(sizeFixtures.oneSize.group)!; // "… 500 gram"
  assert.deepEqual(sizeStep(named, memo), { ask: false, offer: named });
  const sized = { ...offer, contentAmount: 1, contentUnit: "kg" };
  assert.deepEqual(sizeStep(sized, memo), { ask: false, offer: sized });

  // Remembered: the size is sent again without a request, every scrape.
  memo.remember(offer.name, { contentAmount: 0.9, contentUnit: "kg" });
  const step = sizeStep(offer, memo);
  assert.equal(step.ask, false);
  assert.equal(!step.ask && step.offer.contentAmount, 0.9);

  // Remembered "no one size": not asked again either.
  const multi = parseBonusGroup(sizeFixtures.noSize.group)!;
  memo.remember(multi.name, null);
  assert.deepEqual(sizeStep(multi, memo), { ask: false, offer: multi });
});
