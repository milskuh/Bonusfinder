// src/scrapers/match-report-calc.ts
// The arithmetic behind `npm run db:match-report` (match-report.ts): how many
// products are on offer at two or more supermarkets, which pairs of products are
// probably the same article under two match keys, which linked products have
// unit prices that disagree too much, how complete the price history is, and how
// many ended offers the archive kept. Pure and database-free, so every rule is
// unit-tested (match-report-calc.test.ts); the script only fetches and prints.
import { isLabelName } from "@/lib/offer-text";
import { productMatchKey, type ProductIdentity } from "./product-match";
import { dealKey } from "./size-change";

/** Gall & Gall is a drinks shop, not a supermarket: counted on its own. */
export const GALL_SLUG = "gall";

/** A product as the report needs it. */
export interface ReportProduct extends ProductIdentity {
  id: string;
  name: string;
  brand: string | null;
  nameBrand: string | null;
  category: string;
}

/** A current or upcoming offer as the report needs it. */
export interface ReportOffer {
  productId: string;
  store: string; // Supermarket.slug
  validFrom: Date;
  validUntil: Date;
  pricePerUnit: number | null;
  pricePerUnitOf: string | null;
  /** The sale price, for telling one deal from another (duplicateDeals). Optional: null when absent. */
  salePrice?: number | null;
}

/** Whether an offer runs at moment `at` (both ends inclusive, as the site reads them). */
export const runsAt = (o: Pick<ReportOffer, "validFrom" | "validUntil">, at: Date) =>
  o.validFrom.getTime() <= at.getTime() && at.getTime() <= o.validUntil.getTime();

/** Per product: the stores with an offer running at `at`. */
export function storesByProduct(offers: readonly ReportOffer[], at: Date): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const o of offers) {
    if (!runsAt(o, at)) continue;
    let set = out.get(o.productId);
    if (!set) out.set(o.productId, (set = new Set()));
    set.add(o.store);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Coverage
// ---------------------------------------------------------------------------

export interface CoverageRow {
  category: string; // a Category value, or TOTAL_ROW
  /** Products with an offer at one or more supermarkets (Gall & Gall not counted). */
  products: number;
  /** Of those, products with an offer at two or more supermarkets. */
  multi: number;
  /** multi / products as a percentage, one decimal; null when products is 0. */
  pct: number | null;
  /** Products with an offer at Gall & Gall. */
  gall: number;
  /** Of those, products that also have an offer at a supermarket. */
  gallAlsoSupermarket: number;
}

export const TOTAL_ROW = "Totaal";

const pct = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);

/**
 * Coverage per category of the offers running at `at`, largest category first,
 * with a total row last. A product without a category entry is skipped.
 */
export function coverage(
  categoryOf: ReadonlyMap<string, string>,
  offers: readonly ReportOffer[],
  at: Date,
): CoverageRow[] {
  const rows = new Map<string, CoverageRow>();
  const total: CoverageRow = { category: TOTAL_ROW, products: 0, multi: 0, pct: null, gall: 0, gallAlsoSupermarket: 0 };
  for (const [productId, stores] of storesByProduct(offers, at)) {
    const category = categoryOf.get(productId);
    if (category == null) continue;
    let row = rows.get(category);
    if (!row) rows.set(category, (row = { category, products: 0, multi: 0, pct: null, gall: 0, gallAlsoSupermarket: 0 }));
    const supermarkets = [...stores].filter((s) => s !== GALL_SLUG).length;
    const atGall = stores.has(GALL_SLUG);
    for (const r of [row, total]) {
      if (supermarkets >= 1) r.products++;
      if (supermarkets >= 2) r.multi++;
      if (atGall) r.gall++;
      if (atGall && supermarkets >= 1) r.gallAlsoSupermarket++;
    }
  }
  const list = [...rows.values()].sort((a, b) => b.products - a.products || b.gall - a.gall || a.category.localeCompare(b.category));
  for (const r of [...list, total]) r.pct = pct(r.multi, r.products);
  return [...list, total];
}

// ---------------------------------------------------------------------------
// 2. Near matches
// ---------------------------------------------------------------------------

/** The two halves of a product's match key: its sorted word set and its pack size ("" = none). */
export function matchParts(p: ProductIdentity): { words: string[]; size: string } {
  const key = productMatchKey(p);
  const bar = key.lastIndexOf("|");
  return { words: key.slice(0, bar).split(" ").filter(Boolean), size: key.slice(bar + 1) };
}

/** Jaccard similarity of two word sets: shared words / all words. 0 when both are empty. */
export function jaccard(a: readonly string[], b: readonly string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  const union = new Set([...A, ...B]).size;
  if (union === 0) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / union;
}

/** The minimum word overlap for the "words" and "brand" kinds. */
export const NEAR_MATCH_JACCARD = 0.8;

export type NearMatchKind = "size" | "words" | "brand";

export const NEAR_MATCH_KINDS: readonly NearMatchKind[] = ["size", "words", "brand"];

export interface NearMatch {
  kind: NearMatchKind;
  /** Word overlap (Jaccard); 1 for the "size" kind. */
  score: number;
  a: string; // product id
  b: string; // product id
}

export interface NearMatches {
  /** Every pair found, per kind, before the limit. */
  totals: Record<NearMatchKind, number>;
  /** Up to `limit` pairs, the kinds taken in turn, best overlap first within a kind. */
  pairs: NearMatch[];
}

/**
 * The brand the near-match kinds compare: `brand`, or when that is empty the
 * brand part of the name (`nameBrand`). Most stores leave `brand` empty and
 * only the name carries it. Null when neither is set.
 */
export function reportBrand(p: Pick<ReportProduct, "brand" | "nameBrand">): string | null {
  return p.brand?.trim() || p.nameBrand?.trim() || null;
}

/**
 * Pairs of products that may be one article under two match keys:
 *   - size:  the same words, a different (or a missing) pack size;
 *   - words: the same pack size and brand, words overlapping at least 80%;
 *   - brand: the same pack size, one of the two without a brand, words
 *            overlapping at least 80% once the brand's words are left out.
 * "Brand" is reportBrand(): `brand`, else `nameBrand`.
 * Only products with a running offer count (the keys of `storesOf`), and a pair
 * whose two products are both only at the same single store is skipped: one
 * store selling two sizes is two articles, not a missed match.
 */
export function nearMatches(
  products: readonly ReportProduct[],
  storesOf: ReadonlyMap<string, ReadonlySet<string>>,
  limit = 100,
): NearMatches {
  const items = products
    .filter((p) => storesOf.has(p.id))
    .map((p) => {
      const parts = matchParts(p);
      const brand = reportBrand(p);
      const brandWords = brand ? matchParts({ name: brand, brand: null }).words : [];
      return { p, ...parts, joined: parts.words.join(" "), brandWords };
    });

  const found: Record<NearMatchKind, NearMatch[]> = { size: [], words: [], brand: [] };
  const crossStore = (a: string, b: string) => {
    const sa = storesOf.get(a)!;
    const sb = storesOf.get(b)!;
    return new Set([...sa, ...sb]).size >= 2;
  };

  const byWords = groupBy(items.filter((i) => i.words.length > 0), (i) => i.joined);
  for (const group of byWords.values()) {
    eachPair(group, (x, y) => {
      if (x.size !== y.size && crossStore(x.p.id, y.p.id)) found.size.push(pair("size", 1, x.p, y.p));
    });
  }

  const bySize = groupBy(items.filter((i) => i.size !== ""), (i) => i.size);
  for (const group of bySize.values()) {
    eachPair(group, (x, y) => {
      if (x.joined === y.joined || !crossStore(x.p.id, y.p.id)) return;
      const bx = x.brandWords.join(" ");
      const by = y.brandWords.join(" ");
      if (bx !== "" && bx === by) {
        const score = jaccard(x.words, y.words);
        if (score >= NEAR_MATCH_JACCARD) found.words.push(pair("words", score, x.p, y.p));
      } else if ((bx === "") !== (by === "")) {
        const [branded, plain] = bx === "" ? [y, x] : [x, y];
        const drop = new Set(branded.brandWords);
        const score = jaccard(branded.words.filter((w) => !drop.has(w)), plain.words);
        if (score >= NEAR_MATCH_JACCARD) found.brand.push(pair("brand", score, x.p, y.p));
      }
    });
  }

  for (const kind of NEAR_MATCH_KINDS) found[kind].sort((m, n) => n.score - m.score || m.a.localeCompare(n.a) || m.b.localeCompare(n.b));
  const pairs: NearMatch[] = [];
  for (let i = 0; pairs.length < limit; i++) {
    const round = NEAR_MATCH_KINDS.map((k) => found[k][i]).filter((m): m is NearMatch => m != null);
    if (round.length === 0) break;
    pairs.push(...round.slice(0, limit - pairs.length));
  }
  return {
    totals: { size: found.size.length, words: found.words.length, brand: found.brand.length },
    pairs,
  };
}

/** A pair in a fixed order (by product name, then id), so the report is stable. */
function pair(kind: NearMatchKind, score: number, x: ReportProduct, y: ReportProduct): NearMatch {
  const cmp = x.name.localeCompare(y.name) || x.id.localeCompare(y.id);
  const [a, b] = cmp <= 0 ? [x, y] : [y, x];
  return { kind, score: Math.round(score * 100) / 100, a: a.id, b: b.id };
}

function groupBy<T>(list: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const t of list) {
    const k = key(t);
    const g = out.get(k);
    if (g) g.push(t);
    else out.set(k, [t]);
  }
  return out;
}

function eachPair<T>(list: readonly T[], fn: (x: T, y: T) => void) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) fn(list[i], list[j]);
}

// ---------------------------------------------------------------------------
// 3. Suspect links
// ---------------------------------------------------------------------------

/** Unit prices further apart than this factor make a linked product suspect. */
export const SUSPECT_FACTOR = 3;

export interface SuspectLink {
  productId: string;
  unit: string;
  /** Highest unit price / lowest, two decimals. */
  ratio: number;
  /** The cheapest running unit price per store, cheapest first. */
  perStore: { store: string; pricePerUnit: number }[];
}

/**
 * Products with offers running at `at` at two or more stores whose unit prices
 * (in the same unit) differ by more than SUSPECT_FACTOR: likely two articles
 * under one product. Largest ratio first.
 */
export function suspectLinks(offers: readonly ReportOffer[], at: Date, factor = SUSPECT_FACTOR): SuspectLink[] {
  // product → unit → store → cheapest unit price
  const prices = new Map<string, Map<string, Map<string, number>>>();
  for (const o of offers) {
    if (!runsAt(o, at) || o.pricePerUnit == null || !(o.pricePerUnit > 0) || !o.pricePerUnitOf) continue;
    const unit = o.pricePerUnitOf.trim().toLowerCase();
    let units = prices.get(o.productId);
    if (!units) prices.set(o.productId, (units = new Map()));
    let stores = units.get(unit);
    if (!stores) units.set(unit, (stores = new Map()));
    const prev = stores.get(o.store);
    if (prev == null || o.pricePerUnit < prev) stores.set(o.store, o.pricePerUnit);
  }
  const out: SuspectLink[] = [];
  for (const [productId, units] of prices) {
    for (const [unit, stores] of units) {
      if (stores.size < 2) continue;
      const perStore = [...stores].map(([store, pricePerUnit]) => ({ store, pricePerUnit })).sort((a, b) => a.pricePerUnit - b.pricePerUnit || a.store.localeCompare(b.store));
      const ratio = perStore[perStore.length - 1].pricePerUnit / perStore[0].pricePerUnit;
      if (ratio > factor) out.push({ productId, unit, ratio: Math.round(ratio * 100) / 100, perStore });
    }
  }
  return out.sort((a, b) => b.ratio - a.ratio || a.productId.localeCompare(b.productId) || a.unit.localeCompare(b.unit));
}

// ---------------------------------------------------------------------------
// 4. Price history
// ---------------------------------------------------------------------------

/** One store's PriceHistory points in one week (Monday "YYYY-MM-DD", Amsterdam time). */
export interface HistoryWeekRow {
  store: string;
  week: string;
  points: number;
  offerPoints: number;
  offerWithDeal: number;
  regularPoints: number;
  first: Date;
  last: Date;
}

export interface HistoryStoreStats {
  store: string;
  points: number;
  first: Date;
  last: Date;
  offerPoints: number;
  offerWithDeal: number;
  /** offerWithDeal / offerPoints as a percentage, one decimal; null without offer points. */
  dealShare: number | null;
  regularPoints: number;
  /** Weeks between the first and the last point without a single point. */
  gapWeeks: number;
  /** Those weeks as runs: "2026-W43" or "2026-W43 t/m 2026-W44". */
  gaps: string[];
}

/** Per store, from weekly rows: totals, first and last point, and the empty weeks. */
export function historyStats(rows: readonly HistoryWeekRow[]): HistoryStoreStats[] {
  const byStore = groupBy(rows, (r) => r.store);
  const out: HistoryStoreStats[] = [];
  for (const [store, list] of byStore) {
    const weeks = new Set(list.map((r) => r.week));
    const sorted = [...weeks].sort();
    const missing: string[] = [];
    for (let w = sorted[0]; w < sorted[sorted.length - 1]; w = addDays(w, 7)) if (!weeks.has(w)) missing.push(w);
    const sum = (f: (r: HistoryWeekRow) => number) => list.reduce((n, r) => n + f(r), 0);
    const offerPoints = sum((r) => r.offerPoints);
    const offerWithDeal = sum((r) => r.offerWithDeal);
    out.push({
      store,
      points: sum((r) => r.points),
      first: new Date(Math.min(...list.map((r) => r.first.getTime()))),
      last: new Date(Math.max(...list.map((r) => r.last.getTime()))),
      offerPoints,
      offerWithDeal,
      dealShare: pct(offerWithDeal, offerPoints),
      regularPoints: sum((r) => r.regularPoints),
      gapWeeks: missing.length,
      gaps: weekRuns(missing),
    });
  }
  return out.sort((a, b) => a.store.localeCompare(b.store));
}

/** "YYYY-MM-DD" plus n days. */
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The ISO week of a "YYYY-MM-DD" date: "2026-W43". */
export function isoWeek(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const day = date.getUTCDay() || 7; // Monday 1 … Sunday 7
  date.setUTCDate(date.getUTCDate() + 4 - day); // the Thursday of this week decides the year
  const year = date.getUTCFullYear();
  const week = Math.ceil(((date.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Consecutive Mondays as runs of ISO weeks. */
export function weekRuns(mondays: readonly string[]): string[] {
  const sorted = [...mondays].sort();
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === addDays(sorted[j], 7)) j++;
    runs.push(i === j ? isoWeek(sorted[i]) : `${isoWeek(sorted[i])} t/m ${isoWeek(sorted[j])}`);
    i = j + 1;
  }
  return runs;
}

// ---------------------------------------------------------------------------
// 5. Product counts
// ---------------------------------------------------------------------------

export interface ProductCounts {
  total: number;
  noBrand: number;
  noNameBrand: number;
  noBrandNorNameBrand: number;
  /** No contentAmount/contentUnit from the store. */
  noStoreSize: number;
  /** No pack size at all: none from the store and none in the name (an empty size in the match key). */
  noSize: number;
  /** The "name" is a promo label ("OP=OP", all capitals). */
  labelName: number;
}

export function productCounts(products: readonly ReportProduct[]): ProductCounts {
  const c: ProductCounts = { total: 0, noBrand: 0, noNameBrand: 0, noBrandNorNameBrand: 0, noStoreSize: 0, noSize: 0, labelName: 0 };
  for (const p of products) {
    const noBrand = !p.brand?.trim();
    const noNameBrand = !p.nameBrand?.trim();
    c.total++;
    if (noBrand) c.noBrand++;
    if (noNameBrand) c.noNameBrand++;
    if (noBrand && noNameBrand) c.noBrandNorNameBrand++;
    if (p.contentAmount == null || !p.contentUnit) c.noStoreSize++;
    if (matchParts(p).size === "") c.noSize++;
    if (isLabelName(p.name)) c.labelName++;
  }
  return c;
}

export interface StoreSizeRow {
  store: string;
  /** Offers running at the moment. */
  offers: number;
  /** Of those, offers whose product has no contentAmount/contentUnit from the store. */
  noStoreSize: number;
  /** Of those, offers whose product has no pack size at all (none from the store, none in the name). */
  noSize: number;
  /** noSize / offers as a percentage, one decimal; null without offers. */
  noSizePct: number | null;
}

/**
 * Per store: running offers whose product has no pack size, most gaps first.
 * An offer whose product is unknown is skipped.
 */
export function sizeGapsByStore(
  offers: readonly ReportOffer[],
  productsById: ReadonlyMap<string, ReportProduct>,
  at: Date,
): StoreSizeRow[] {
  const rows = new Map<string, StoreSizeRow>();
  const sizeOf = new Map<string, { store: boolean; any: boolean }>();
  for (const o of offers) {
    if (!runsAt(o, at)) continue;
    const p = productsById.get(o.productId);
    if (!p) continue;
    let s = sizeOf.get(p.id);
    if (!s) sizeOf.set(p.id, (s = { store: p.contentAmount != null && !!p.contentUnit, any: matchParts(p).size !== "" }));
    let row = rows.get(o.store);
    if (!row) rows.set(o.store, (row = { store: o.store, offers: 0, noStoreSize: 0, noSize: 0, noSizePct: null }));
    row.offers++;
    if (!s.store) row.noStoreSize++;
    if (!s.any) row.noSize++;
  }
  const list = [...rows.values()];
  for (const r of list) r.noSizePct = pct(r.noSize, r.offers);
  return list.sort((a, b) => b.noSize - a.noSize || a.store.localeCompare(b.store));
}

export interface DuplicateDeal {
  store: string;
  /** size-change.ts dealKey: weekly ad, name, brand and sale price. */
  deal: string;
  productIds: string[];
}

/**
 * Running deals stored twice: one store, one weekly ad, the same name, brand and
 * sale price, on two or more products. A pack size that appears in the source
 * must not cause this (size-change.ts, offer-plan.ts); the report shows it.
 */
export function duplicateDeals(
  offers: readonly ReportOffer[],
  productsById: ReadonlyMap<string, ReportProduct>,
  at: Date,
): DuplicateDeal[] {
  const groups = new Map<string, { store: string; deal: string; ids: Set<string> }>();
  for (const o of offers) {
    if (!runsAt(o, at)) continue;
    const p = productsById.get(o.productId);
    if (!p) continue;
    const deal = dealKey({ name: p.name, brand: p.brand, salePrice: o.salePrice ?? null, validFrom: o.validFrom });
    const k = `${o.store}::${deal}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { store: o.store, deal, ids: new Set() }));
    g.ids.add(o.productId);
  }
  return [...groups.values()]
    .filter((g) => g.ids.size > 1)
    .map((g) => ({ store: g.store, deal: g.deal, productIds: [...g.ids].sort() }))
    .sort((a, b) => a.store.localeCompare(b.store) || a.deal.localeCompare(b.deal));
}

// ---------------------------------------------------------------------------
// 6. Deal archive
// ---------------------------------------------------------------------------

/** DealArchive rows of one store, by the week they were archived (Monday "YYYY-MM-DD", Amsterdam time). */
export interface ArchiveWeekRow {
  store: string;
  week: string;
  rows: number;
}

export interface ArchiveTable {
  stores: string[];
  /** One line per week, oldest first: rows per store (0 when none) and the week's total. */
  weeks: { week: string; perStore: number[]; total: number }[];
  perStoreTotal: number[];
  total: number;
}

/** The archive as a week × store table, every store of `stores` as a column. */
export function archiveTable(rows: readonly ArchiveWeekRow[], stores: readonly string[]): ArchiveTable {
  const cols = [...new Set([...stores, ...rows.map((r) => r.store)])].sort();
  const weeks = [...new Set(rows.map((r) => r.week))].sort().map((week) => {
    const perStore = cols.map((s) => rows.filter((r) => r.week === week && r.store === s).reduce((n, r) => n + r.rows, 0));
    return { week, perStore, total: perStore.reduce((n, v) => n + v, 0) };
  });
  const perStoreTotal = cols.map((_, i) => weeks.reduce((n, w) => n + w.perStore[i], 0));
  return { stores: cols, weeks, perStoreTotal, total: perStoreTotal.reduce((n, v) => n + v, 0) };
}
