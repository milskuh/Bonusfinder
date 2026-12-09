// src/scrapers/redecide.ts
// The full category decision (CATEGORIZATION_REDESIGN.md §4.4) for products
// already in the database, from their stored evidence and cached classifier
// result. Shared by db:recategorize (all products) and the scrape (the products
// it just wrote), so both always agree:
//
//   1. a manual pin (CategoryOverride)                      → manual
//   2. a store label that allows one category               → source
//   3. the cached classifier result (ProductClassification) → llm, with confidence
//   4. otherwise the keyword fallback                       → rule
//
// Callers write only manual/source/llm decisions. A `rule` decision means "no
// better evidence": the scrape keeps what the scraper decided, and recategorize
// leaves the product alone (D5).
import { Category, CategorySource, type Prisma } from "@prisma/client";
import { db } from "../lib/db";
import { inputHash, type Classification } from "./classifier/classify";
import { storedEvidence, type Dump, type StoredEvidence } from "./classifier/stored-evidence";
import { CONFIDENCE_SCORE, decideWithClassifier } from "./decide";
import { productMatchKey } from "./product-match";

const PAGE = 1000;
const WRITE_CHUNK = 500;

/** A cached classifier result as stored, with the hash of the evidence it saw. */
export type StoredClassification = Omit<Classification, "id"> & { inputHash: string };

export interface Redecision {
  id: string;
  name: string;
  stores: string;
  /** The product has a current offer (it is on the site). */
  current: boolean;
  from: Category;
  to: Category;
  fromSource: CategorySource;
  toSource: CategorySource;
  fromConfidence: number | null;
  confidence: number | null;
  /** Why this product belongs on the review list, or null. */
  conflict: string | null;
  /** The classifier's reason, when there is a cached result. */
  reason: string | null;
  /** The cached result was made from different evidence (reclassify it). */
  stale: boolean;
}

/** True when writing `r` changes the stored category, source or confidence. */
export const changes = (r: Redecision) => r.to !== r.from || r.toSource !== r.fromSource || r.confidence !== r.fromConfidence;

/** The decision for one product. Pure: everything it needs is passed in. */
export function decideStored(
  p: { id: string; name: string; brand: string | null; description: string | null; category: Category; categorySource: CategorySource; categoryConfidence: number | null },
  ev: StoredEvidence,
  current: boolean,
  stored: StoredClassification | undefined,
  pinned: Category | undefined,
): Redecision {
  const c: Classification | null = stored
    ? { id: p.id, category: stored.category, isFood: stored.isFood, confidence: stored.confidence, outsideAllowed: stored.outsideAllowed, reason: stored.reason }
    : null;
  const d = decideWithClassifier(
    { store: ev.input.stores[0] ?? "", name: p.name, hints: [p.brand, p.description], storeCategory: null, verdict: ev.verdict },
    c,
  );
  return {
    id: p.id, name: p.name, stores: ev.input.stores.join(","), current,
    from: p.category,
    to: pinned ?? d.category,
    fromSource: p.categorySource,
    toSource: pinned ? CategorySource.manual : d.categorySource,
    fromConfidence: p.categoryConfidence,
    confidence: !pinned && d.confidence ? CONFIDENCE_SCORE[d.confidence] : null,
    conflict: pinned ? null : d.conflict ?? (ev.multiStoreConflict ? `stores' labels disagree: ${ev.input.labels.join(" | ")}` : null),
    reason: stored?.reason ?? null,
    stale: stored ? stored.inputHash !== inputHash(ev.input) : false,
  };
}

/**
 * Decide every product matching `where`, reading the database in sequential pages
 * (no parallel bursts at production). Evidence comes from each product's current
 * offers, or all its offers when it has none; `dump` fills labels the offers
 * don't carry yet (see stored-evidence.ts).
 */
export async function redecide(where: Prisma.ProductWhereInput, dump: Dump = new Map()): Promise<Redecision[]> {
  const classifications = new Map(
    (await db.productClassification.findMany({
      where: { product: where },
      select: { productId: true, inputHash: true, category: true, isFood: true, confidence: true, outsideAllowed: true, reason: true },
    })).map(({ productId, ...c }) => [productId, c]),
  );
  const overrides = new Map(
    (await db.categoryOverride.findMany({ select: { productMatchKey: true, category: true } })).map((o) => [o.productMatchKey, o.category]),
  );

  const now = new Date();
  const rows: Redecision[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await db.product.findMany({
      where,
      take: PAGE,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: "asc" },
      select: {
        id: true, name: true, brand: true, description: true, subcategory: true,
        contentAmount: true, contentUnit: true,
        category: true, categorySource: true, categoryConfidence: true,
        offers: { select: { storeCategory: true, validUntil: true, supermarket: { select: { slug: true } } } },
      },
    });
    if (page.length === 0) break;
    cursor = page[page.length - 1].id;
    for (const p of page) {
      const currentOffers = p.offers.filter((o) => o.validUntil >= now);
      const current = currentOffers.length > 0;
      const ev = storedEvidence({ ...p, offers: current ? currentOffers : p.offers }, dump);
      const pinned = overrides.get(
        productMatchKey({ name: p.name, brand: p.brand, contentAmount: p.contentAmount == null ? null : Number(p.contentAmount), contentUnit: p.contentUnit }),
      );
      rows.push(decideStored(p, ev, current, classifications.get(p.id), pinned));
    }
  }
  return rows;
}

/**
 * Write the given decisions (only those that change something), grouped per
 * (category, source, confidence) and sent one statement at a time.
 * Returns the number of product rows updated.
 */
export async function writeDecisions(rows: Redecision[]): Promise<number> {
  const groups = new Map<string, { data: { category: Category; categorySource: CategorySource; categoryConfidence: number | null }; ids: string[] }>();
  for (const r of rows) {
    if (!changes(r)) continue;
    const key = `${r.to}|${r.toSource}|${r.confidence}`;
    const g = groups.get(key) ?? { data: { category: r.to, categorySource: r.toSource, categoryConfidence: r.confidence }, ids: [] };
    g.ids.push(r.id);
    groups.set(key, g);
  }
  let written = 0;
  for (const { data, ids } of groups.values()) {
    for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
      written += (await db.product.updateMany({ where: { id: { in: ids.slice(i, i + WRITE_CHUNK) } }, data })).count;
    }
  }
  return written;
}
