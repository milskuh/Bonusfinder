// Unit tests for the every-offer list on the store and category pages. Run with
// `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, offerIndexRows, type OfferIndexSource } from "./offer-index";
import { euroLabel } from "./seo";

function offer(over: Partial<OfferIndexSource> = {}): OfferIndexSource {
  return {
    id: "o1",
    productName: "Hollandse komkommer",
    storeName: "Albert Heijn",
    offerText: null,
    discountPercent: null,
    salePrice: 0.89,
    originalPrice: null,
    // Sunday 23:59:59 in Dutch time, stored in UTC.
    validUntil: new Date("2026-12-13T22:59:59Z"),
    ...over,
  };
}

test("cleanName strips footnote stars and extra spaces", () => {
  assert.equal(cleanName("  Alle  Lay's chips** "), "Alle Lay's chips");
});

test("a row has the store's own promo label, the price and the last day", () => {
  const [row] = offerIndexRows([offer({ offerText: "2 VOOR 3.99", salePrice: 3.99 })]);
  assert.equal(row.name, "Hollandse komkommer");
  assert.equal(row.store, "Albert Heijn");
  assert.equal(row.deal, "2 VOOR 3.99");
  assert.equal(row.price, euroLabel(3.99));
  assert.equal(row.until, "13 december");
});

test("without a label, a discount becomes 'x% korting'; no discount, no deal text", () => {
  assert.equal(offerIndexRows([offer({ discountPercent: 25 })])[0].deal, "25% korting");
  assert.equal(offerIndexRows([offer()])[0].deal, null);
});

test("the old price is shown only when it is higher than the sale price", () => {
  assert.equal(offerIndexRows([offer({ salePrice: 1.5, originalPrice: 2 })])[0].price, `${euroLabel(1.5)} (was ${euroLabel(2)})`);
  assert.equal(offerIndexRows([offer({ salePrice: 1.5, originalPrice: 1.5 })])[0].price, euroLabel(1.5));
  assert.equal(offerIndexRows([offer({ salePrice: null })])[0].price, null);
});

test("an end time just after midnight counts for the day before", () => {
  // 00:59 Monday in Dutch time: the AH scraper's "Sunday 23:59:59" in UTC.
  const [row] = offerIndexRows([offer({ validUntil: new Date("2026-12-13T23:59:59Z") })]);
  assert.equal(row.until, "13 december");
});

test("rows sort by store, then by product name, every offer kept", () => {
  const rows = offerIndexRows([
    offer({ id: "a", storeName: "Jumbo", productName: "appels" }),
    offer({ id: "b", storeName: "Albert Heijn", productName: "Zuurkool" }),
    offer({ id: "c", storeName: "Albert Heijn", productName: "bananen" }),
    offer({ id: "d", storeName: "Albert Heijn", productName: "Appels" }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["d", "c", "b", "a"],
  );
});

test("an offer whose name is empty after cleaning is left out", () => {
  assert.equal(offerIndexRows([offer({ productName: " ** " })]).length, 0);
});
