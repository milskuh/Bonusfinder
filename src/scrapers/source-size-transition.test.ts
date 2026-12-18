// What happens to a running deal when its store starts sending the pack size
// (source-size.ts). The steps persist.ts takes for one store's scrape are
// replayed here on a small in-memory catalogue, with the same pure functions:
// match key (product-match.ts), size-change takeover (size-change.ts) and the
// offer plan with moved deals (offer-plan.ts). The check is the one in the
// match report: no deal twice in one store's weekly ad (duplicateDeals).
//
// The 9 December 2026 Aldi case is the reason: Aldi started sending sizes, 73
// deals got a new match key, and each showed twice until it expired.
import { test } from "node:test";
import assert from "node:assert/strict";
import { duplicateDeals, type ReportOffer, type ReportProduct } from "./match-report-calc";
import { buildOfferPlan, type ExistingOffer, type OfferWrite } from "./offer-plan";
import { productMatchKey } from "./product-match";
import { dealKey, matchSizeChanges } from "./size-change";
import { parseSourceSize } from "./source-size";

const WEEK = { validFrom: new Date("2026-12-14T23:00:00Z"), validUntil: new Date("2026-12-21T22:59:59Z") };
const NOW = new Date("2026-12-17T12:00:00Z");

interface Product {
  id: string;
  name: string;
  brand: string | null;
  contentAmount: number | null;
  contentUnit: string | null;
}
interface Offer {
  id: string;
  productId: string;
  store: string;
  salePrice: number | null;
  validFrom: Date;
  validUntil: Date;
}
interface Catalogue {
  products: Product[];
  offers: Offer[];
}
interface Scraped {
  name: string;
  brand: string | null;
  salePrice: number | null;
  sizeLabel: string | null;
}

const running = (o: Offer) => o.validFrom <= NOW && o.validUntil >= NOW;

/** One store's scrape, as persist.ts steps 2 and 3 run it. Returns a new catalogue. */
function scrape(db: Catalogue, store: string, scraped: Scraped[]): Catalogue {
  const products = db.products.map((p) => ({ ...p }));
  const offers = db.offers.map((o) => ({ ...o }));
  const byId = new Map(products.map((p) => [p.id, p]));
  const idByKey = new Map(products.map((p) => [productMatchKey(p), p.id]));

  const incoming = scraped.map((s) => {
    const size = parseSourceSize(s.sizeLabel);
    return { ...s, ...WEEK, contentAmount: size?.contentAmount ?? null, contentUnit: size?.contentUnit ?? null };
  });
  const keys = incoming.map((o) => productMatchKey(o));
  const hitByKey = new Set(keys.map((k) => idByKey.get(k)).filter(Boolean));
  const activeExisting = offers.filter((o) => o.store === store && o.validUntil >= NOW);
  const elsewhere = (productId: string) =>
    offers.some((o) => o.productId === productId && o.store !== store && o.validUntil >= NOW);
  const takeable = activeExisting.filter((o) => !hitByKey.has(o.productId) && !elsewhere(o.productId));
  const resize = matchSizeChanges(
    incoming.map((o, i) => (idByKey.has(keys[i]) ? null : o)),
    takeable.map((o) => ({ ...byId.get(o.productId)!, productId: o.productId, salePrice: o.salePrice, validFrom: o.validFrom })),
  );

  const writes: OfferWrite[] = incoming.map((o, i) => {
    let productId = idByKey.get(keys[i]) ?? resize.get(i);
    const resized = resize.get(i);
    if (resized) Object.assign(byId.get(resized)!, { contentAmount: o.contentAmount, contentUnit: o.contentUnit });
    if (!productId) {
      productId = `new-${products.length}`;
      const p = { id: productId, name: o.name, brand: o.brand, contentAmount: o.contentAmount, contentUnit: o.contentUnit };
      products.push(p);
      byId.set(p.id, p);
    }
    idByKey.set(keys[i], productId);
    return {
      productId,
      deal: dealKey(o),
      data: {
        salePrice: o.salePrice,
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
        ...WEEK,
      },
    };
  });
  const existing: ExistingOffer[] = activeExisting.map((o) => {
    const p = db.products.find((x) => x.id === o.productId)!;
    return { ...o, originalPrice: null, deal: dealKey({ name: p.name, brand: p.brand, salePrice: o.salePrice, validFrom: o.validFrom }) };
  });

  const plan = buildOfferPlan(existing, writes, NOW);
  for (const u of plan.updates) {
    const row = offers.find((o) => o.id === u.id)!;
    if (u.productId) row.productId = u.productId;
  }
  for (const c of plan.creates) {
    offers.push({ id: `offer-${offers.length}`, productId: c.productId, store, salePrice: c.data.salePrice, ...WEEK });
  }
  return { products, offers };
}

function duplicates(db: Catalogue) {
  const products = new Map<string, ReportProduct>(
    db.products.map((p) => [p.id, { ...p, nameBrand: null, category: "overig" }]),
  );
  const offers: ReportOffer[] = db.offers.map((o) => ({ ...o, pricePerUnit: null, pricePerUnitOf: null }));
  return duplicateDeals(offers, products, NOW);
}

const storeRows = (db: Catalogue, store: string) => db.offers.filter((o) => o.store === store && running(o));

const spruiten = (id: string, size: number | null = null): Product => ({
  id,
  name: "Spruiten",
  brand: null,
  contentAmount: size,
  contentUnit: size == null ? null : "kg",
});
const offerOf = (id: string, productId: string, store: string, salePrice: number): Offer => ({ id, productId, store, salePrice, ...WEEK });

test("a size the store starts sending keeps the running deal on its product", () => {
  // Aldi sent no size for Spruiten; from today its salesUnit "750 g" is read.
  const before: Catalogue = { products: [spruiten("p-old")], offers: [offerOf("o1", "p-old", "aldi", 1.19)] };
  const after = scrape(before, "aldi", [{ name: "Spruiten", brand: null, salePrice: 1.19, sizeLabel: "750 g" }]);

  assert.equal(after.products.length, 1, "no new product");
  assert.deepEqual(storeRows(after, "aldi").map((o) => [o.id, o.productId]), [["o1", "p-old"]]);
  // The product now has the size, so the next scrape matches it by key.
  assert.equal(after.products[0].contentAmount, 0.75);
  assert.deepEqual(duplicates(after), []);
  // And the scrape after that changes nothing.
  const again = scrape(after, "aldi", [{ name: "Spruiten", brand: null, salePrice: 1.19, sizeLabel: "750 g" }]);
  assert.deepEqual(again, after);
});

test("a size that matches another store's product moves the running row there", () => {
  // Lidl already has Spruiten 750 g. Aldi's deal now has the same key: the
  // deal joins Lidl's product, and Aldi's row goes with it.
  const before: Catalogue = {
    products: [spruiten("p-old"), spruiten("p-lidl", 0.75)],
    offers: [offerOf("o1", "p-old", "aldi", 1.19), offerOf("o2", "p-lidl", "lidl", 1.29)],
  };
  const after = scrape(before, "aldi", [{ name: "Spruiten", brand: null, salePrice: 1.19, sizeLabel: "750 g" }]);

  assert.equal(after.products.length, 2, "no new product");
  assert.deepEqual(storeRows(after, "aldi").map((o) => [o.id, o.productId]), [["o1", "p-lidl"]]);
  assert.deepEqual(duplicates(after), []);
});

test("a product another store also has keeps it; the sized deal gets its own product and its row", () => {
  // Jumbo has the size-less product too, so Aldi cannot take it over: the deal
  // goes to a new product, and the running row moves with it (no second row).
  const before: Catalogue = {
    products: [spruiten("p-old")],
    offers: [offerOf("o1", "p-old", "aldi", 1.19), offerOf("o2", "p-old", "jumbo", 1.49)],
  };
  const after = scrape(before, "aldi", [{ name: "Spruiten", brand: null, salePrice: 1.19, sizeLabel: "750 g" }]);

  assert.equal(after.products.length, 2);
  const [row] = storeRows(after, "aldi");
  assert.equal(storeRows(after, "aldi").length, 1);
  assert.equal(row.id, "o1");
  assert.notEqual(row.productId, "p-old");
  assert.deepEqual(storeRows(after, "jumbo").map((o) => o.productId), ["p-old"]);
  assert.deepEqual(duplicates(after), []);
});

test("multipacks and labels without one size", () => {
  // A size the reader refuses ("175-250 g") changes nothing: the deal stays put.
  const before: Catalogue = { products: [spruiten("p-old")], offers: [offerOf("o1", "p-old", "aldi", 1.19)] };
  const after = scrape(before, "aldi", [{ name: "Spruiten", brand: null, salePrice: 1.19, sizeLabel: "175-250 g" }]);
  assert.deepEqual(after, before);
});

test("two deals with the same name and price are left alone (no guessing)", () => {
  // One to one only: two size-less products with the same running deal.
  const before: Catalogue = {
    products: [spruiten("p-a"), { ...spruiten("p-b"), brand: "" }],
    offers: [offerOf("o1", "p-a", "aldi", 1.19), offerOf("o2", "p-b", "aldi", 1.19)],
  };
  const after = scrape(before, "aldi", [{ name: "Spruiten", brand: null, salePrice: 1.19, sizeLabel: "750 g" }]);
  // Neither product is taken over; the deal gets a new product and a new row.
  assert.equal(after.products.length, 3);
  assert.equal(storeRows(after, "aldi").length, 3);
  // This case was a duplicate before the size came too: the report shows it.
  assert.equal(duplicates(before).length, 1);
});

test("a product with no running deal that comes back with a size gets a new product", () => {
  // Known limit, kept on purpose (G1-03 merges these pairs): without a running
  // offer there is no deal to recognise, and the size makes a new match key.
  const before: Catalogue = { products: [spruiten("p-old")], offers: [] };
  const after = scrape(before, "aldi", [{ name: "Spruiten", brand: null, salePrice: 1.19, sizeLabel: "750 g" }]);
  assert.equal(after.products.length, 2);
  assert.equal(storeRows(after, "aldi")[0].productId, "new-1");
});
