// Unit tests for the pure "cheapest basket" optimiser. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  optimizeBasket,
  type BasketLine,
  type BasketOffer,
  type BasketProduct,
} from "./basket";

// --- Terse fixture builders (only the fields under test vary) ----------------

const prod = (id: string): BasketProduct => ({
  id,
  name: id,
  nameEn: null,
  brand: null,
  imageUrl: null,
});

const line = (productId: string, quantity = 1): BasketLine => ({
  productId,
  quantity,
  product: prod(productId),
});

const offer = (
  productId: string,
  slug: string,
  salePriceCents: number | null,
  offerText: string | null = null,
): BasketOffer => ({
  productId,
  supermarket: { slug, name: slug.toUpperCase(), logoUrl: null },
  salePriceCents,
  offerText,
});

test("an item cheaper at store B than A: multi-store picks B, both stores appear single-store", () => {
  const res = optimizeBasket(
    [line("milk")],
    [offer("milk", "ah", 199), offer("milk", "jumbo", 149)],
  );

  assert.equal(res.multiStore.lines.length, 1);
  assert.equal(res.multiStore.lines[0].supermarket.slug, "jumbo");
  assert.equal(res.multiStore.lines[0].unitPriceCents, 149);
  assert.equal(res.multiStore.totalCents, 149);
  assert.equal(res.multiStore.storeCount, 1);

  // Both stores can price it, cheapest total first.
  assert.deepEqual(
    res.singleStore.perStore.map((p) => [p.supermarket.slug, p.totalCents]),
    [["jumbo", 149], ["ah", 199]],
  );
  assert.equal(res.singleStore.best?.supermarket.slug, "jumbo");

  // Compared with the cheapest store that has everything (jumbo, 149): no difference.
  assert.equal(res.savings.compareStore?.slug, "jumbo");
  assert.equal(res.savings.amountCents, 0);
  assert.equal(res.savings.percent, 0);

  assert.equal(res.pricedItemCount, 1);
  assert.deepEqual(res.needsAttention, []);
});

test("tie on price is broken deterministically by slug ascending", () => {
  const res = optimizeBasket(
    [line("x")],
    [offer("x", "jumbo", 100), offer("x", "ah", 100)],
  );

  assert.equal(res.multiStore.lines[0].supermarket.slug, "ah");
  assert.equal(res.multiStore.totalCents, 100);
});

test("an item priced at only one store: covered there, no saving to be had", () => {
  const res = optimizeBasket([line("eggs")], [offer("eggs", "ah", 250)]);

  assert.equal(res.multiStore.totalCents, 250);
  assert.equal(res.multiStore.lines[0].supermarket.slug, "ah");
  assert.equal(res.singleStore.perStore.length, 1);
  assert.deepEqual(res.singleStore.best?.coverage, { covered: 1, total: 1 });
  assert.equal(res.savings.amountCents, 0);
  assert.equal(res.savings.percent, 0);
});

test("an item whose offers are all price-less promos → needs attention, never €0", () => {
  const res = optimizeBasket(
    [line("cola")],
    [offer("cola", "ah", null, "1+1 gratis"), offer("cola", "jumbo", null, "2e halve prijs")],
  );

  // Excluded from every total.
  assert.equal(res.multiStore.totalCents, 0);
  assert.equal(res.multiStore.lines.length, 0);
  assert.equal(res.singleStore.perStore.length, 0);
  assert.equal(res.singleStore.best, null);
  assert.equal(res.pricedItemCount, 0);

  // Surfaced with its promo text (representative = first by slug) + all promos.
  assert.equal(res.needsAttention.length, 1);
  const item = res.needsAttention[0];
  assert.equal(item.reason, "no-price");
  assert.equal(item.offerText, "1+1 gratis");
  assert.deepEqual(
    item.promos.map((p) => [p.supermarket.slug, p.offerText]),
    [["ah", "1+1 gratis"], ["jumbo", "2e halve prijs"]],
  );
});

test("an item with no active offer anywhere → needs attention, reason no-offer", () => {
  const res = optimizeBasket([line("caviar")], [offer("milk", "ah", 100)]);

  assert.equal(res.needsAttention.length, 1);
  assert.equal(res.needsAttention[0].reason, "no-offer");
  assert.equal(res.needsAttention[0].offerText, null);
  assert.deepEqual(res.needsAttention[0].promos, []);
  assert.equal(res.pricedItemCount, 0);
});

test("quantity multiplies the unit price into the line and store totals", () => {
  const res = optimizeBasket([line("water", 3)], [offer("water", "lidl", 89)]);

  assert.equal(res.multiStore.lines[0].quantity, 3);
  assert.equal(res.multiStore.lines[0].unitPriceCents, 89);
  assert.equal(res.multiStore.lines[0].lineTotalCents, 267);
  assert.equal(res.multiStore.totalCents, 267);
  assert.equal(res.singleStore.best?.totalCents, 267);
});

test("multi-item basket: savings and coverage across stores", () => {
  const res = optimizeBasket(
    [line("milk"), line("bread"), line("cheese")],
    [
      offer("milk", "ah", 100),
      offer("milk", "jumbo", 120),
      offer("bread", "ah", 200),
      offer("bread", "jumbo", 150),
      offer("cheese", "ah", 300), // only AH carries cheese
    ],
  );

  // Multi-store: milk@ah 100 + bread@jumbo 150 + cheese@ah 300 = 550, over 2 stores.
  assert.equal(res.multiStore.totalCents, 550);
  assert.equal(res.multiStore.storeCount, 2);
  assert.deepEqual(
    res.multiStore.lines.map((l) => [l.productId, l.supermarket.slug, l.lineTotalCents]),
    [["milk", "ah", 100], ["bread", "jumbo", 150], ["cheese", "ah", 300]],
  );

  // Single store: AH has all 3 (600) and wins over Jumbo, which is cheaper (270)
  // but has only 2 of 3.
  assert.equal(res.singleStore.best?.supermarket.slug, "ah");
  assert.equal(res.singleStore.best?.totalCents, 600);
  assert.deepEqual(res.singleStore.best?.coverage, { covered: 3, total: 3 });
  const jumbo = res.singleStore.perStore.find((p) => p.supermarket.slug === "jumbo");
  assert.equal(jumbo?.totalCents, 270);
  assert.deepEqual(jumbo?.coverage, { covered: 2, total: 3 });

  // Compared with the only store that has all 3 (AH, 600): 600 − 550 = 50 = 8.3%.
  assert.equal(res.savings.compareStore?.slug, "ah");
  assert.equal(res.savings.amountCents, 50);
  assert.equal(res.savings.percent, 8.3);

  assert.equal(res.pricedItemCount, 3);
  assert.deepEqual(res.needsAttention, []);
});

test("mixed basket: priced, price-less, and no-offer items coexist correctly", () => {
  const res = optimizeBasket(
    [line("milk"), line("cola"), line("caviar")],
    [
      offer("milk", "ah", 100),
      offer("milk", "jumbo", 120),
      offer("cola", "ah", null, "1+1 gratis"),
    ],
  );

  assert.equal(res.itemCount, 3);
  assert.equal(res.pricedItemCount, 1);
  assert.equal(res.multiStore.totalCents, 100);

  // Needs-attention preserves input order: cola (no-price) then caviar (no-offer).
  assert.deepEqual(
    res.needsAttention.map((n) => [n.productId, n.reason]),
    [["cola", "no-price"], ["caviar", "no-offer"]],
  );
});

test("no single store covers the whole basket: multi-store spans stores, nothing to compare with", () => {
  // A only at X, B only at Y — buying both needs two stores.
  const res = optimizeBasket(
    [line("A"), line("B")],
    [offer("A", "x", 1000), offer("B", "y", 1000)],
  );

  assert.equal(res.multiStore.totalCents, 2000);
  assert.equal(res.multiStore.storeCount, 2);

  // Each store covers only half, so no store buys the same products as the
  // multi-store plan: there is no store to compare with.
  assert.equal(res.savings.compareStore, null);
  assert.equal(res.savings.compareTotalCents, 0);
  assert.equal(res.savings.amountCents, 0);
  assert.equal(res.savings.percent, 0);
  assert.deepEqual(res.singleStore.best?.coverage, { covered: 1, total: 2 });
});

test("empty basket yields an all-zero result, no crash", () => {
  const res = optimizeBasket([], []);

  assert.equal(res.itemCount, 0);
  assert.equal(res.pricedItemCount, 0);
  assert.equal(res.multiStore.totalCents, 0);
  assert.equal(res.multiStore.storeCount, 0);
  assert.equal(res.singleStore.best, null);
  assert.equal(res.savings.amountCents, 0);
  assert.deepEqual(res.needsAttention, []);
});

// --- Deals (src/lib/deal.ts) -------------------------------------------------

test("'2 voor 5,00' (AH stores the bundle price): two items cost 5,00, not 10,00", () => {
  const res = optimizeBasket([line("soup", 2)], [offer("soup", "ah", 500, "2 VOOR 5.00")]);
  const l = res.multiStore.lines[0];
  assert.deepEqual([l.lineTotalCents, l.unitPriceCents, l.received], [500, 250, 2]);
});

test("one item of '2 voor 5,00' is two items for 5,00, so a 2,79 single at another store wins", () => {
  const res = optimizeBasket(
    [line("soup", 1)],
    [offer("soup", "ah", 500, "2 VOOR 5.00"), offer("soup", "jumbo", 279)],
  );
  assert.equal(res.multiStore.lines[0].supermarket.slug, "jumbo");
  const ah = res.singleStore.perStore.find((p) => p.supermarket.slug === "ah")!;
  assert.deepEqual([ah.lines[0].lineTotalCents, ah.lines[0].received], [500, 2]);
});

test("'1+1 gratis' with the price of one item: pay for half", () => {
  const res = optimizeBasket([line("cola", 2)], [offer("cola", "plus", 299, "1+1 GRATIS")]);
  const l = res.multiStore.lines[0];
  assert.deepEqual([l.lineTotalCents, l.received], [299, 2]);
  assert.equal(res.needsAttention.length, 0);
});

test("'2e halve prijs' (DekaMarkt prices the two): two cost the sale price", () => {
  const res = optimizeBasket([line("pickles", 2)], [offer("pickles", "dekamarkt", 353, "2e halve PRIJS")]);
  assert.deepEqual([res.multiStore.lines[0].lineTotalCents, res.multiStore.lines[0].received], [353, 2]);
});

test("Gall & Gall's '2 voor 69,-' is one bottle at 35,99, two at 69,-", () => {
  const offers = [offer("whisky", "gall", 3599, "2 voor 69,-")];
  assert.equal(optimizeBasket([line("whisky", 1)], offers).multiStore.lines[0].lineTotalCents, 3599);
  assert.equal(optimizeBasket([line("whisky", 2)], offers).multiStore.lines[0].lineTotalCents, 6900);
});

test("a price per weight never enters a total: it needs attention", () => {
  const res = optimizeBasket([line("ham")], [offer("ham", "ah", 199, "100 GRAM VOOR 1.99")]);
  assert.equal(res.multiStore.lines.length, 0);
  assert.equal(res.needsAttention[0].reason, "no-price");
  assert.equal(res.needsAttention[0].offerText, "100 GRAM VOOR 1.99");
});

// --- Single store: more products first, then the lower total ------------------

test("one store has every product: it wins over a cheaper store with fewer", () => {
  // The case found on the site: Dirk has both (0,49 + 0,89), Hoogvliet only one (0,99).
  const res = optimizeBasket(
    [line("hutspot"), line("appelsientje")],
    [
      offer("hutspot", "dirk", 49),
      offer("appelsientje", "dirk", 89),
      offer("appelsientje", "hoogvliet", 99),
    ],
  );
  assert.equal(res.singleStore.best?.supermarket.slug, "dirk");
  assert.equal(res.singleStore.best?.totalCents, 138);
  assert.deepEqual(res.singleStore.best?.coverage, { covered: 2, total: 2 });
  assert.deepEqual(
    res.singleStore.perStore.map((p) => [p.supermarket.slug, p.coverage.covered, p.totalCents]),
    [["dirk", 2, 138], ["hoogvliet", 1, 99]],
  );
});

test("no store has every product: the most products win, then the lower total", () => {
  // x has a+b (900), y has c only (100), z has a+c (300): x and z both have 2.
  const res = optimizeBasket(
    [line("a"), line("b"), line("c")],
    [
      offer("a", "x", 400),
      offer("b", "x", 500),
      offer("c", "y", 100),
      offer("a", "z", 200),
      offer("c", "z", 100),
    ],
  );
  assert.deepEqual(
    res.singleStore.perStore.map((p) => [p.supermarket.slug, p.coverage.covered, p.totalCents]),
    [["z", 2, 300], ["x", 2, 900], ["y", 1, 100]],
  );
  assert.deepEqual(res.singleStore.best?.coverage, { covered: 2, total: 3 });
  // Nobody has all three, so there is no store to compare the multi-store total with.
  assert.equal(res.savings.compareStore, null);
  assert.equal(res.savings.amountCents, 0);
});

test("same number of products at a different price: the cheaper store wins", () => {
  const res = optimizeBasket(
    [line("a"), line("b")],
    [offer("a", "x", 300), offer("b", "x", 300), offer("a", "y", 250), offer("b", "y", 300)],
  );
  assert.equal(res.singleStore.best?.supermarket.slug, "y");
  assert.equal(res.singleStore.best?.totalCents, 550);
  assert.deepEqual(
    res.singleStore.perStore.map((p) => p.supermarket.slug),
    ["y", "x"],
  );
});

test("the comparison skips a store that lacks a product", () => {
  // big has both (300); pricey has only b but for 900. Comparing with pricey
  // would claim 900 − 250; the only fair comparison is big (300 − 250).
  const res = optimizeBasket(
    [line("a"), line("b")],
    [
      offer("a", "big", 100),
      offer("b", "big", 200),
      offer("b", "cheap", 150),
      offer("b", "pricey", 900),
    ],
  );
  assert.equal(res.multiStore.totalCents, 250);
  assert.equal(res.savings.compareStore?.slug, "big");
  assert.equal(res.savings.compareTotalCents, 300);
  assert.equal(res.savings.amountCents, 50);
  assert.equal(res.savings.percent, 16.7);
});

test("the comparison uses the cheapest store that has every product, not the priciest", () => {
  // x has both for 500, y has both for 400, z has only b for 100.
  // Multi-store: a@y 150 + b@z 100 = 250. Compared with y (400), not x (500).
  const res = optimizeBasket(
    [line("a"), line("b")],
    [
      offer("a", "x", 200),
      offer("b", "x", 300),
      offer("a", "y", 150),
      offer("b", "y", 250),
      offer("b", "z", 100),
    ],
  );
  assert.equal(res.multiStore.totalCents, 250);
  assert.equal(res.singleStore.best?.supermarket.slug, "y");
  assert.equal(res.savings.compareStore?.slug, "y");
  assert.equal(res.savings.compareTotalCents, 400);
  assert.equal(res.savings.amountCents, 150);
  assert.equal(res.savings.percent, 37.5);
});
