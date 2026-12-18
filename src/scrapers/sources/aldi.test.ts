// Unit tests for the Aldi scraper's pure helpers. Run with `npm test`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Category } from "@prisma/client";
import { aldiSize, aldiStoreCategory, parseAldiOffers, productToOffer, type AldiProduct } from "./aldi";

// --- parseAldiOffers ---------------------------------------------------------

test("parseAldiOffers reads the OFFER_GET algoliaDataMap from __NEXT_DATA__", () => {
  const apiData = JSON.stringify([
    ["OFFER_GET", { res: { algoliaDataMap: { "1": { objectID: "1", name: "A" }, "2": { objectID: "2", name: "B" } } } }],
    ["PAGE_MGNL_GET", { res: {} }],
  ]);
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { apiData } },
  })}</script></html>`;
  const products = parseAldiOffers(html);
  assert.equal(products.length, 2);
  assert.deepEqual(products.map((p) => p.name).sort(), ["A", "B"]);
});

test("parseAldiOffers throws clearly when the payload is missing", () => {
  assert.throws(() => parseAldiOffers("<html>no next data</html>"), /__NEXT_DATA__ not found/);
});

// --- productToOffer ----------------------------------------------------------

const withStrike: AldiProduct = {
  objectID: "1202915",
  name: "Special cornets",
  brandName: "MUCCI",
  isAvailable: true,
  salesUnit: "6 stuks",
  mainCategoryID: "ijs",
  productSlug: "special-cornets-1202915",
  assets: [
    { type: "gallery", url: "https://s7g10.scene7.com/is/image/aldinord/g" },
    { type: "primary", url: "https://s7g10.scene7.com/is/image/aldinord/p" },
  ],
  currentPrice: {
    priceValue: 1.89,
    strikePrice: { strikePriceValue: 2.99 },
    basePrice: [{ basePriceValue: 3.71, basePriceScale: "l" }],
    priceTagLabels: { promoText1: "-36%" },
    validFrom: 1785103200, // 2026-07-27 (NL)
    validUntil: 1785707999, // 2026-08-02 (NL)
  },
};

test("productToOffer computes a real discount from the strike price", () => {
  const offer = productToOffer(withStrike)!;
  assert.equal(offer.name, "Special cornets");
  assert.equal(offer.brand, "MUCCI");
  assert.equal(offer.salePrice, 1.89);
  assert.equal(offer.originalPrice, 2.99);
  assert.equal(offer.discountPercent, 37); // round((2.99-1.89)/2.99*100)
  assert.equal(offer.offerText, null);
  assert.equal(offer.imageUrl, "https://s7g10.scene7.com/is/image/aldinord/p"); // primary preferred
  assert.equal(offer.deepLink, "https://www.aldi.nl/product/special-cornets-1202915.html");
  assert.equal(offer.subcategory, "ijs");
  assert.equal(offer.validUntil.toISOString().slice(0, 10), "2026-08-02");
});

test("productToOffer backs the pack size out of the base price (per l/kg) when Aldi sends no size label", () => {
  const offer = productToOffer({ ...withStrike, salesUnit: undefined })!;
  // basePrice 3.71/l with sale 1.89 → contentAmount ≈ 0.509 l, so persist's
  // salePrice/contentAmount reproduces ~3.71/l.
  assert.equal(offer.contentUnit, "l");
  assert.ok(offer.contentAmount != null && Math.abs(offer.contentAmount - 1.89 / 3.71) < 0.001);
});

test("productToOffer treats a lone price (no strike) as no discount", () => {
  const offer = productToOffer({
    objectID: "1201308",
    name: "Aster",
    isAvailable: true,
    salesUnit: "Per stuk",
    mainCategoryID: "offer",
    currentPrice: { priceValue: 1.99, priceTagLabels: { promoText1: "OP=OP" }, validFrom: 1785103200, validUntil: 1785707999 },
  })!;
  assert.equal(offer.salePrice, 1.99);
  assert.equal(offer.originalPrice, null);
  assert.equal(offer.discountPercent, null);
  assert.equal(offer.offerText, null);
  assert.equal(offer.brand, null);
});

test("productToOffer maps a 'N VOOR' tag to a multi-buy (no synthesized %)", () => {
  const offer = productToOffer({
    objectID: "1216090",
    name: "Quickwash afwasmiddel",
    isAvailable: true,
    salesUnit: "350 ml",
    currentPrice: {
      priceValue: 3, // bundle price for 2
      strikePrice: { strikePriceValue: 5.98 },
      priceTagLabels: { promoText1: "2 VOOR" },
      validFrom: 1785103200,
      validUntil: 1785707999,
    },
  })!;
  assert.equal(offer.offerText, "2 voor 3,00");
  assert.equal(offer.salePrice, 3); // bundle price kept
  assert.equal(offer.originalPrice, null); // multi-buy: was-price dropped
  assert.equal(offer.discountPercent, null); // never synthesized
  // The size of one pack: persist.ts prices "2 voor" per item (src/lib/deal.ts).
  assert.equal(offer.contentAmount, 0.35);
  assert.equal(offer.contentUnit, "l");
});

test("productToOffer skips unusable products", () => {
  assert.equal(productToOffer({ name: "  ", currentPrice: { priceValue: 1 } }), null);
  assert.equal(productToOffer({ name: "X", isAvailable: false, currentPrice: { priceValue: 1 } }), null);
  assert.equal(productToOffer({ name: "X", currentPrice: {} }), null); // no price
  assert.equal(productToOffer({ name: "X" }), null);
});

test("productToOffer categorizes from the name", () => {
  const offer = productToOffer({
    name: "Zalmfilet",
    isAvailable: true,
    currentPrice: { priceValue: 4.99, validFrom: 1785103200, validUntil: 1785707999 },
  })!;
  assert.equal(offer.category, Category.VIS);
});

// --- categorisation evidence (redesign step 2) -------------------------------

test("aldiStoreCategory keeps every path at the deepest level", () => {
  assert.equal(
    aldiStoreCategory({
      lvl0: ["Vlees, vis en vega", "ALDI merken"],
      lvl1: ["Vlees, vis en vega > Vegetarisch en vegan", "ALDI merken > My Vay"],
    }),
    "Vlees, vis en vega > Vegetarisch en vegan | ALDI merken > My Vay",
  );
  assert.equal(aldiStoreCategory({ lvl0: ["Feestassortiment"] }), "Feestassortiment");
  assert.equal(aldiStoreCategory(undefined), null);
  assert.equal(aldiStoreCategory({ lvl0: [] }), null);
});

test("productToOffer: an 'offer'-group product has no store category but keeps its description", () => {
  const offer = productToOffer({
    ...withStrike,
    mainCategoryID: "offer",
    shortDescription: "Potmaat:  12 cm.",
  })!;
  assert.equal(offer.storeCategory, null);
  assert.equal(offer.description, "Potmaat: 12 cm.");
  assert.equal(offer.subcategory, "offer"); // unchanged: categories don't move in this step
});

test("productToOffer stores the hierarchy as the store category", () => {
  const offer = productToOffer({
    ...withStrike,
    hierarchicalCategories: { lvl0: ["Kaas en vleeswaren"], lvl1: ["Kaas en vleeswaren > Kaas"] },
  })!;
  assert.equal(offer.storeCategory, "Kaas en vleeswaren > Kaas");
});

// --- A deal that starts later in the week: read the promotion, not today's price ---

test("productToOffer reads a promotion that starts later, not today's regular price (16 Dec 2026)", () => {
  const product: AldiProduct = {
    objectID: "friet",
    name: "Verse friet",
    salesUnit: "700 g",
    currentPrice: {
      priceValue: 1.67,
      basePrice: [{ basePriceScale: "kg", basePriceValue: 2.39 }],
      validFrom: 1796770800,
      validUntil: 1797548399,
    },
    promotionPrices: [
      {
        priceValue: 1.29,
        strikePrice: { strikePriceValue: 1.67 },
        basePrice: [{ basePriceScale: "kg", basePriceValue: 1.84 }],
        priceTagLabels: { promoText1: "-22%" },
        validFrom: 1797548400,
        validUntil: 1797807599,
      },
    ],
  };
  const offer = productToOffer(product, new Date("2026-12-16T12:00:00Z"))!;
  assert.equal(offer.salePrice, 1.29);
  assert.equal(offer.originalPrice, 1.67);
  assert.equal(offer.discountPercent, 23);
  assert.equal(offer.validFrom.toISOString(), new Date(1797548400 * 1000).toISOString());
});

test("productToOffer keeps today's price for an OP=OP special without a regular price", () => {
  const product: AldiProduct = {
    objectID: "amaryllis",
    name: "Amaryllis",
    currentPrice: { priceValue: 2.99, validFrom: 1797375600, validUntil: 1797807599 },
    promotionPrices: [{ priceValue: 2.99, priceTagLabels: { promoText1: "OP=OP" }, validFrom: 1797375600, validUntil: 1797807599 }],
  };
  const offer = productToOffer(product, new Date("2026-12-16T12:00:00Z"))!;
  assert.equal(offer.salePrice, 2.99);
  assert.equal(offer.originalPrice, null);
});

// --- Pack size from Aldi's own salesUnit label (fixtures/aldi-size.json) ------

const sizeFixture = JSON.parse(readFileSync(join(__dirname, "fixtures", "aldi-size.json"), "utf8")) as {
  products: AldiProduct[];
};
const real = (name: string): AldiProduct => {
  const product = sizeFixture.products.find((p) => p.name === name);
  if (!product) throw new Error(`no fixture product ${name}`);
  return product;
};
const sizeOf = (product: AldiProduct) => {
  const offer = productToOffer(product)!;
  return { contentAmount: offer.contentAmount, contentUnit: offer.contentUnit };
};

test("Aldi size: the salesUnit label wins over the rounded base-price size (Spruiten 750 g, not 0.748 kg)", () => {
  assert.deepEqual(sizeOf(real("Spruiten")), { contentAmount: 0.75, contentUnit: "kg" });
});

test("Aldi size: a '2 VOOR' deal gets the size of one pack from the label", () => {
  const chips = productToOffer(real("Chips"))!;
  assert.equal(chips.offerText, "2 voor 3,00");
  assert.deepEqual({ contentAmount: chips.contentAmount, contentUnit: chips.contentUnit }, { contentAmount: 0.17, contentUnit: "kg" });
});

test("Aldi size: a piece count without a base price ('6 stuks')", () => {
  assert.deepEqual(sizeOf(real("Appels")), { contentAmount: 6, contentUnit: "stuk" });
});

test("Aldi size: a range ('175-250 g') is no size, and the base price is not used instead", () => {
  assert.deepEqual(sizeOf(real("Snoep")), { contentAmount: null, contentUnit: null });
  // Aldi sent no base price for Snoep; with one, the label still says there is no one size.
  const withBase = { basePriceValue: 7.99, basePriceScale: "kg" };
  assert.equal(aldiSize("175-250 g", withBase, 1.69, false), null);
  assert.equal(aldiSize("Ca. 200 g", withBase, 1.69, false), null);
});

test("Aldi size: 'Per stuk' is no size", () => {
  assert.deepEqual(sizeOf(real("Courgette")), { contentAmount: null, contentUnit: null });
  assert.equal(aldiSize("Per stuk", { basePriceValue: 1.18, basePriceScale: "kg" }, 0.59, false), null);
});

test("Aldi size: 'Per kg' is one kilo; 'Inhoud: 4 stuks, 400 g' is the pack weight", () => {
  assert.deepEqual(sizeOf(real("Zoete aardappelen")), { contentAmount: 1, contentUnit: "kg" });
  assert.deepEqual(sizeOf(real("Rundersaucijzen")), { contentAmount: 0.4, contentUnit: "kg" });
});

test("Aldi size: without a label the size still comes from the base price, but not for a bundle", () => {
  const { salesUnit: _label, ...spruiten } = real("Spruiten");
  assert.deepEqual(sizeOf(spruiten), { contentAmount: 0.748, contentUnit: "kg" });
  const { salesUnit: _chipsLabel, ...chips } = real("Chips");
  assert.deepEqual(sizeOf(chips), { contentAmount: null, contentUnit: null });
});
