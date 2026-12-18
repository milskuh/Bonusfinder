// Unit tests for match-report-calc.ts, the arithmetic of `npm run db:match-report`.
// Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  archiveTable,
  coverage,
  duplicateDeals,
  historyStats,
  isoWeek,
  jaccard,
  matchParts,
  nearMatches,
  productCounts,
  reportBrand,
  sizeGapsByStore,
  storesByProduct,
  suspectLinks,
  TOTAL_ROW,
  weekRuns,
  type HistoryWeekRow,
  type ReportOffer,
  type ReportProduct,
} from "./match-report-calc";

// Thursday 18 December 2026, noon; folders here run Monday 15 to Sunday 21 December.
const NOW = new Date("2026-12-18T12:00:00Z");
const NEXT = new Date("2026-12-25T12:00:00Z");
const THIS_WEEK = { validFrom: new Date("2026-12-15T00:00:00Z"), validUntil: new Date("2026-12-21T22:59:59Z") };
const NEXT_WEEK = { validFrom: new Date("2026-12-22T00:00:00Z"), validUntil: new Date("2026-12-28T22:59:59Z") };

const offer = (productId: string, store: string, over: Partial<ReportOffer> = {}): ReportOffer => ({
  productId,
  store,
  ...THIS_WEEK,
  pricePerUnit: null,
  pricePerUnitOf: null,
  ...over,
});

const product = (id: string, name: string, over: Partial<ReportProduct> = {}): ReportProduct => ({
  id,
  name,
  brand: null,
  nameBrand: null,
  category: "OVERIG",
  contentAmount: null,
  contentUnit: null,
  ...over,
});

const stores = (entries: Record<string, string[]>) => new Map(Object.entries(entries).map(([id, s]) => [id, new Set(s)]));

// ---------------------------------------------------------------------------
// coverage
// ---------------------------------------------------------------------------

test("coverage: no offers gives only a zero total row", () => {
  assert.deepEqual(coverage(new Map(), [], NOW), [
    { category: TOTAL_ROW, products: 0, multi: 0, pct: null, gall: 0, gallAlsoSupermarket: 0 },
  ]);
});

test("coverage: one product at one supermarket is covered once, at none twice", () => {
  const rows = coverage(new Map([["p1", "ZUIVEL"]]), [offer("p1", "ah")], NOW);
  assert.deepEqual(rows[0], { category: "ZUIVEL", products: 1, multi: 0, pct: 0, gall: 0, gallAlsoSupermarket: 0 });
});

test("coverage: two supermarkets count as multi; two offers at one store do not", () => {
  const cat = new Map([["p1", "SODA"], ["p2", "SODA"]]);
  const rows = coverage(cat, [offer("p1", "ah"), offer("p1", "jumbo"), offer("p2", "lidl"), offer("p2", "lidl")], NOW);
  assert.deepEqual(rows[0], { category: "SODA", products: 2, multi: 1, pct: 50, gall: 0, gallAlsoSupermarket: 0 });
});

test("coverage: Gall & Gall is counted apart, never as a second supermarket", () => {
  const cat = new Map([["wine", "ALCOHOL"], ["beer", "ALCOHOL"]]);
  const rows = coverage(cat, [offer("wine", "gall"), offer("beer", "gall"), offer("beer", "jumbo")], NOW);
  assert.deepEqual(rows[0], { category: "ALCOHOL", products: 1, multi: 0, pct: 0, gall: 2, gallAlsoSupermarket: 1 });
});

test("coverage: only offers running at the moment count (this week vs next week)", () => {
  const cat = new Map([["p1", "FRUIT"]]);
  const offers = [offer("p1", "ah"), offer("p1", "plus", NEXT_WEEK), offer("p1", "dirk", NEXT_WEEK)];
  assert.equal(coverage(cat, offers, NOW)[0].multi, 0);
  assert.equal(coverage(cat, offers, NEXT)[0].multi, 1);
  assert.equal(coverage(cat, offers, NEXT)[0].products, 1);
});

test("coverage: largest category first, total row last; a product without category is skipped", () => {
  const cat = new Map([["a", "VIS"], ["b", "KAAS"], ["c", "KAAS"]]);
  const rows = coverage(cat, [offer("a", "ah"), offer("b", "ah"), offer("c", "aldi"), offer("unknown", "ah")], NOW);
  assert.deepEqual(rows.map((r) => r.category), ["KAAS", "VIS", TOTAL_ROW]);
  assert.equal(rows[2].products, 3);
});

test("coverage: 300 products, a third at two supermarkets", () => {
  const cat = new Map<string, string>();
  const offers: ReportOffer[] = [];
  for (let i = 0; i < 300; i++) {
    cat.set(`p${i}`, "HOUDBAAR");
    offers.push(offer(`p${i}`, "ah"));
    if (i % 3 === 0) offers.push(offer(`p${i}`, "jumbo"));
  }
  const total = coverage(cat, offers, NOW).at(-1)!;
  assert.deepEqual([total.products, total.multi, total.pct], [300, 100, 33.3]);
});

test("storesByProduct: the stores with a running offer per product", () => {
  const map = storesByProduct([offer("p1", "ah"), offer("p1", "ah"), offer("p1", "lidl"), offer("p2", "plus", NEXT_WEEK)], NOW);
  assert.deepEqual([...map.keys()], ["p1"]);
  assert.deepEqual([...map.get("p1")!].sort(), ["ah", "lidl"]);
});

// ---------------------------------------------------------------------------
// matchParts, jaccard
// ---------------------------------------------------------------------------

test("matchParts: the word set and the pack size of the match key", () => {
  assert.deepEqual(matchParts({ name: "Coca-Cola Regular 1,5 L", brand: null }), { words: ["coca", "cola", "regular"], size: "1.5l" });
  assert.deepEqual(matchParts({ name: "Bananen", brand: null }), { words: ["bananen"], size: "" });
  assert.deepEqual(matchParts({ name: "Pindakaas", brand: null, contentAmount: 350, contentUnit: "g" }), { words: ["pindakaas"], size: "0.35kg" });
});

test("jaccard: shared words over all words", () => {
  assert.equal(jaccard(["a", "b"], ["a", "b"]), 1);
  assert.equal(jaccard(["a"], ["b"]), 0);
  assert.equal(jaccard([], []), 0);
  assert.equal(jaccard(["a", "b", "c", "d"], ["a", "b", "c", "d", "e"]), 0.8);
  assert.equal(jaccard(["a", "a", "b"], ["a", "b"]), 1);
});

// ---------------------------------------------------------------------------
// nearMatches
// ---------------------------------------------------------------------------

const cola15 = product("cola15", "Coca-Cola Regular 1,5 L");
const cola1 = product("cola1", "Coca-Cola Regular 1 L");
const colaNoSize = product("colaX", "Coca-Cola Regular");

test("nearMatches: nothing in, nothing out", () => {
  assert.deepEqual(nearMatches([], new Map()), { totals: { size: 0, words: 0, brand: 0 }, pairs: [] });
});

test("nearMatches: same words, other size, at two stores", () => {
  const r = nearMatches([cola15, cola1], stores({ cola15: ["ah"], cola1: ["jumbo"] }));
  assert.deepEqual(r.totals, { size: 1, words: 0, brand: 0 });
  assert.deepEqual(r.pairs, [{ kind: "size", score: 1, a: "cola1", b: "cola15" }]);
});

test("nearMatches: a missing size is an other size", () => {
  const r = nearMatches([cola15, colaNoSize], stores({ cola15: ["ah"], colaX: ["dirk"] }));
  assert.equal(r.totals.size, 1);
});

test("nearMatches: two sizes only at the same single store are two articles, not a pair", () => {
  const r = nearMatches([cola15, cola1], stores({ cola15: ["ah"], cola1: ["ah"] }));
  assert.equal(r.totals.size, 0);
  const shared = nearMatches([cola15, cola1], stores({ cola15: ["ah", "plus"], cola1: ["ah"] }));
  assert.equal(shared.totals.size, 1);
});

test("nearMatches: a product without a running offer is left out", () => {
  assert.equal(nearMatches([cola15, cola1], stores({ cola15: ["ah"] })).totals.size, 0);
});

const chips = (id: string, name: string, brand: string | null = "Lay's") =>
  product(id, name, { brand, contentAmount: 200, contentUnit: "g" });

test("nearMatches: same size and brand, words overlapping at least 80%", () => {
  const a = chips("a", "Lay's Chips Paprika Oven Baked");
  const b = chips("b", "Lay's Chips Paprika Oven Baked Ribbel"); // 6 of 7 words shared
  const r = nearMatches([a, b], stores({ a: ["ah"], b: ["jumbo"] }));
  assert.deepEqual(r.totals, { size: 0, words: 1, brand: 0 });
  assert.equal(r.pairs[0].score, 0.86);
});

test("nearMatches: below 80% overlap, or another brand, is no pair", () => {
  const a = chips("a", "Lay's Chips Paprika");
  const b = chips("b", "Lay's Chips Naturel Ribbel");
  assert.equal(nearMatches([a, b], stores({ a: ["ah"], b: ["jumbo"] })).totals.words, 0);
  const c = chips("c", "Chips Paprika Oven Baked", "Croky");
  const d = chips("d", "Chips Paprika Oven Baked", "Pringles");
  const r = nearMatches([c, d], stores({ c: ["ah"], d: ["jumbo"] }));
  assert.deepEqual(r.totals, { size: 0, words: 0, brand: 0 });
});

test("nearMatches: same size, one without brand, the same words once the brand is left out", () => {
  const calve = product("calve", "Calvé Pindakaas", { brand: "Calvé", contentAmount: 350, contentUnit: "g" });
  const plain = product("plain", "Pindakaas", { contentAmount: 350, contentUnit: "g" });
  const r = nearMatches([calve, plain], stores({ calve: ["ah"], plain: ["lidl"] }));
  assert.deepEqual(r.totals, { size: 0, words: 0, brand: 1 });
  assert.deepEqual(r.pairs[0], { kind: "brand", score: 1, a: "calve", b: "plain" });
});

test("reportBrand: brand first, else nameBrand, else none", () => {
  assert.equal(reportBrand({ brand: "Calvé", nameBrand: "Unilever" }), "Calvé");
  assert.equal(reportBrand({ brand: "  ", nameBrand: "Alpro" }), "Alpro");
  assert.equal(reportBrand({ brand: null, nameBrand: null }), null);
  assert.equal(reportBrand({ brand: null, nameBrand: " " }), null);
});

test("nearMatches: nameBrand stands in for an empty brand", () => {
  // Same brand via nameBrand on one side and brand on the other → a "words" pair.
  const a = product("a", "Alpro Sojadrink Houdbaar Naturel", { nameBrand: "Alpro", contentAmount: 1, contentUnit: "l" });
  const b = product("b", "Alpro Sojadrink Houdbaar Naturel Ongezoet", { brand: "Alpro", contentAmount: 1, contentUnit: "l" });
  assert.deepEqual(nearMatches([a, b], stores({ a: ["plus"], b: ["ah"] })).totals, { size: 0, words: 1, brand: 0 });
  // nameBrand on one side, nothing on the other → a "brand" pair once "alpro" is left out.
  const c = product("c", "Alpro Sojadrink Houdbaar", { nameBrand: "Alpro", contentAmount: 1, contentUnit: "l" });
  const d = product("d", "Sojadrink Houdbaar", { contentAmount: 1, contentUnit: "l" });
  const r = nearMatches([c, d], stores({ c: ["plus"], d: ["lidl"] }));
  assert.deepEqual(r.totals, { size: 0, words: 0, brand: 1 });
  assert.equal(r.pairs[0].score, 1);
});

test("nearMatches: a brandless product of another size is no brand pair", () => {
  const calve = product("calve", "Calvé Pindakaas", { brand: "Calvé", contentAmount: 350, contentUnit: "g" });
  const plain = product("plain", "Pindakaas", { contentAmount: 600, contentUnit: "g" });
  assert.equal(nearMatches([calve, plain], stores({ calve: ["ah"], plain: ["lidl"] })).totals.brand, 0);
});

test("nearMatches: the limit takes the kinds in turn and keeps the full totals", () => {
  const products: ReportProduct[] = [];
  const where: Record<string, string[]> = {};
  for (let i = 0; i < 120; i++) {
    products.push(product(`s${i}a`, `Product ${i} Een 1 L`), product(`s${i}b`, `Product ${i} Een 2 L`));
    where[`s${i}a`] = ["ah"];
    where[`s${i}b`] = ["jumbo"];
  }
  products.push(chips("w1", "Lay's Chips Paprika Oven Baked"), chips("w2", "Lay's Chips Paprika Oven Baked Ribbel"));
  where.w1 = ["ah"];
  where.w2 = ["plus"];
  const r = nearMatches(products, stores(where), 100);
  assert.equal(r.totals.size, 120);
  assert.equal(r.totals.words, 1);
  assert.equal(r.pairs.length, 100);
  assert.deepEqual(r.pairs.slice(0, 2).map((p) => p.kind), ["size", "words"]);
  assert.equal(nearMatches(products, stores(where), 0).pairs.length, 0);
});

test("nearMatches: the longest names still pair", () => {
  const long = "Albert Heijn Excellent Biologische Ambachtelijk Gerookte Noorse Zalmfilet Met Citroen En Dille";
  const r = nearMatches(
    [product("l1", `${long} 150 g`), product("l2", `${long} 0,3 kg`)],
    stores({ l1: ["ah"], l2: ["jumbo"] }),
  );
  assert.equal(r.totals.size, 1);
});

// ---------------------------------------------------------------------------
// suspectLinks
// ---------------------------------------------------------------------------

const ppu = (productId: string, store: string, price: number, unit = "kg", over: Partial<ReportOffer> = {}) =>
  offer(productId, store, { pricePerUnit: price, pricePerUnitOf: unit, ...over });

test("suspectLinks: more than a factor 3 apart is suspect; 3 or less is not", () => {
  assert.deepEqual(suspectLinks([ppu("p", "ah", 1), ppu("p", "jumbo", 3.5)], NOW), [
    { productId: "p", unit: "kg", ratio: 3.5, perStore: [{ store: "ah", pricePerUnit: 1 }, { store: "jumbo", pricePerUnit: 3.5 }] },
  ]);
  assert.deepEqual(suspectLinks([ppu("p", "ah", 1), ppu("p", "jumbo", 3)], NOW), []);
});

test("suspectLinks: only the same unit, two stores, running offers with a price", () => {
  assert.deepEqual(suspectLinks([ppu("p", "ah", 1, "kg"), ppu("p", "jumbo", 9, "l")], NOW), []);
  assert.deepEqual(suspectLinks([ppu("p", "ah", 1), ppu("p", "ah", 9)], NOW), []);
  assert.deepEqual(suspectLinks([ppu("p", "ah", 1), ppu("p", "jumbo", 9, "kg", NEXT_WEEK)], NOW), []);
  assert.deepEqual(suspectLinks([ppu("p", "ah", 1), offer("p", "jumbo"), ppu("p", "lidl", 0)], NOW), []);
});

test("suspectLinks: the cheapest offer per store counts; largest ratio first", () => {
  const r = suspectLinks(
    [ppu("p", "ah", 10), ppu("p", "ah", 2), ppu("p", "plus", 5), ppu("q", "ah", 1), ppu("q", "dirk", 8), ppu("q", "dirk", 9, " KG ")],
    NOW,
  );
  // p: ah's cheapest is 2, plus 5 → 2.5, not suspect. q: dirk's cheapest is 8 (" KG " is kg) → 8.
  assert.deepEqual(r.map((s) => [s.productId, s.ratio]), [["q", 8]]);
});

// ---------------------------------------------------------------------------
// price history
// ---------------------------------------------------------------------------

const week = (store: string, monday: string, points = 10, over: Partial<HistoryWeekRow> = {}): HistoryWeekRow => ({
  store,
  week: monday,
  points,
  offerPoints: points,
  offerWithDeal: 0,
  regularPoints: 0,
  first: new Date(`${monday}T08:00:00Z`),
  last: new Date(`${addDays(monday, 6)}T08:00:00Z`),
  ...over,
});

test("isoWeek: weeks around the turn of the year", () => {
  assert.equal(isoWeek("2026-10-19"), "2026-W43");
  assert.equal(isoWeek("2026-01-01"), "2026-W01");
  assert.equal(isoWeek("2025-12-29"), "2026-W01");
  assert.equal(isoWeek("2027-01-01"), "2026-W53");
  assert.equal(isoWeek("2024-12-30"), "2025-W01");
});

test("weekRuns: consecutive weeks collapse into one run", () => {
  assert.deepEqual(weekRuns([]), []);
  assert.deepEqual(weekRuns(["2026-10-19"]), ["2026-W43"]);
  assert.deepEqual(weekRuns(["2026-10-26", "2026-10-19", "2026-11-16"]), ["2026-W43 t/m 2026-W44", "2026-W47"]);
  assert.deepEqual(weekRuns(["2026-12-28", "2027-01-04"]), ["2026-W53 t/m 2027-W01"]);
});

test("historyStats: no rows, no stores", () => {
  assert.deepEqual(historyStats([]), []);
});

test("historyStats: totals, first and last point, and the autumn gap", () => {
  const rows = [
    week("jumbo", "2026-10-12", 40, { offerWithDeal: 0, regularPoints: 5 }),
    week("jumbo", "2026-11-02", 30, { offerPoints: 20, offerWithDeal: 10, regularPoints: 10 }),
    week("jumbo", "2026-11-09", 30),
    week("ah", "2026-12-14", 5, { offerWithDeal: 5 }),
  ];
  const [ah, jumbo] = historyStats(rows);
  assert.deepEqual(
    { ...jumbo, first: jumbo.first.toISOString(), last: jumbo.last.toISOString() },
    {
      store: "jumbo",
      points: 100,
      first: "2026-10-12T08:00:00.000Z",
      last: "2026-11-15T08:00:00.000Z",
      offerPoints: 90,
      offerWithDeal: 10,
      dealShare: 11.1,
      regularPoints: 15,
      gapWeeks: 2,
      gaps: ["2026-W43 t/m 2026-W44"],
    },
  );
  assert.equal(ah.gapWeeks, 0);
  assert.equal(ah.dealShare, 100);
});

test("historyStats: a store with only regular-price points has no deal share", () => {
  const [s] = historyStats([week("lidl", "2026-12-07", 4, { offerPoints: 0, regularPoints: 4 })]);
  assert.equal(s.dealShare, null);
});

// ---------------------------------------------------------------------------
// product counts
// ---------------------------------------------------------------------------

test("productCounts: zero products", () => {
  assert.deepEqual(productCounts([]), { total: 0, noBrand: 0, noNameBrand: 0, noBrandNorNameBrand: 0, noStoreSize: 0, noSize: 0, labelName: 0 });
});

test("productCounts: brand, size and label names", () => {
  const c = productCounts([
    product("1", "Calvé Pindakaas", { brand: "Calvé", nameBrand: "Calvé", contentAmount: 350, contentUnit: "g" }),
    product("2", "Coca-Cola Regular 1,5 L", { nameBrand: "Coca-Cola" }),
    product("3", "Bananen", { brand: "  " }),
    product("4", "OP=OP SINT"),
    product("5", "BONUS"),
  ]);
  assert.deepEqual(c, { total: 5, noBrand: 4, noNameBrand: 3, noBrandNorNameBrand: 3, noStoreSize: 4, noSize: 3, labelName: 2 });
});

test("sizeGapsByStore: no offers, no rows", () => {
  assert.deepEqual(sizeGapsByStore([], new Map(), NOW), []);
});

test("sizeGapsByStore: per store, running offers without a size from the store and without any size", () => {
  const products = new Map(
    [
      product("sized", "Pindakaas", { contentAmount: 350, contentUnit: "g" }),
      product("named", "Coca-Cola Regular 1,5 L"), // size only in the name
      product("none", "Spruiten"),
    ].map((p) => [p.id, p]),
  );
  const rows = sizeGapsByStore(
    [
      offer("sized", "lidl"),
      offer("named", "jumbo"),
      offer("none", "jumbo"),
      offer("none", "jumbo"), // two offers on one product count twice
      offer("none", "aldi", NEXT_WEEK), // not running now
      offer("unknown", "ah"),
    ],
    products,
    NOW,
  );
  assert.deepEqual(rows, [
    { store: "jumbo", offers: 3, noStoreSize: 3, noSize: 2, noSizePct: 66.7 },
    { store: "lidl", offers: 1, noStoreSize: 0, noSize: 0, noSizePct: 0 },
  ]);
});

test("duplicateDeals: none when every deal is on one product", () => {
  const products = new Map([product("a", "Spruiten"), product("b", "Spruiten", { contentAmount: 0.75, contentUnit: "kg" })].map((p) => [p.id, p]));
  // Same name at two stores, or at one store at two prices, is not a duplicate.
  assert.deepEqual(
    duplicateDeals([offer("a", "jumbo", { salePrice: 1.99 }), offer("b", "lidl", { salePrice: 1.99 }), offer("b", "aldi", { salePrice: 1.49 })], products, NOW),
    [],
  );
  assert.deepEqual(duplicateDeals([], products, NOW), []);
});

test("duplicateDeals: one store, one week, same name, brand and price on two products", () => {
  // The 9 December 2026 case: Aldi sent a size, the deal landed on a new product, the old offer stayed.
  const products = new Map(
    [product("old", "Spruiten"), product("new", "Spruiten", { contentAmount: 0.75, contentUnit: "kg" })].map((p) => [p.id, p]),
  );
  const r = duplicateDeals([offer("old", "aldi", { salePrice: 1.19 }), offer("new", "aldi", { salePrice: 1.19 })], products, NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].store, "aldi");
  assert.deepEqual(r[0].productIds, ["new", "old"]);
  // Next week's ad of the same deal is another week: not a duplicate.
  assert.deepEqual(
    duplicateDeals([offer("old", "aldi", { salePrice: 1.19 }), offer("new", "aldi", { salePrice: 1.19, ...NEXT_WEEK })], products, NEXT),
    [],
  );
});

// ---------------------------------------------------------------------------
// archive
// ---------------------------------------------------------------------------

test("archiveTable: an empty archive still lists every store", () => {
  assert.deepEqual(archiveTable([], ["jumbo", "ah"]), { stores: ["ah", "jumbo"], weeks: [], perStoreTotal: [0, 0], total: 0 });
});

test("archiveTable: rows per week and store, with totals", () => {
  const t = archiveTable(
    [
      { store: "jumbo", week: "2026-12-21", rows: 120 },
      { store: "ah", week: "2026-12-21", rows: 300 },
      { store: "ah", week: "2026-12-28", rows: 280 },
    ],
    ["ah", "jumbo", "lidl"],
  );
  assert.deepEqual(t, {
    stores: ["ah", "jumbo", "lidl"],
    weeks: [
      { week: "2026-12-21", perStore: [300, 120, 0], total: 420 },
      { week: "2026-12-28", perStore: [280, 0, 0], total: 280 },
    ],
    perStoreTotal: [580, 120, 0],
    total: 700,
  });
});
