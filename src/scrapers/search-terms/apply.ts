// src/scrapers/search-terms/apply.ts
// Copying a product's search terms to Product.searchTerms, which the search index
// is built from (SEARCH_REDESIGN.md §4.6): its cached terms (ProductSearchTerms)
// with its one-off fix (SearchTermOverride) applied. Shared by the backfill's
// `apply` (every product) and the daily `db:search-terms` (the products it just
// wrote), so both use the same rule.
import { db } from "../../lib/db";
import { productMatchKey } from "../product-match";
import { withFix } from "./overrides";

type MatchKeyFields = { name: string; brand: string | null; contentAmount: { toString(): string } | null; contentUnit: string | null };
export const matchKey = (p: MatchKeyFields) =>
  productMatchKey({ name: p.name, brand: p.brand, contentAmount: p.contentAmount == null ? null : Number(p.contentAmount), contentUnit: p.contentUnit });

export interface TermsCopy {
  id: string;
  name: string;
  /** What Product.searchTerms holds now. */
  have: string[];
  /** What it should hold: the cached terms with the fix applied. */
  want: string[];
  fixed: boolean;
}

/**
 * What Product.searchTerms holds and should hold, for every product or only for
 * `ids`. Read-only, three reads one after the other.
 */
export async function wantedTerms(ids?: readonly string[]): Promise<TermsCopy[]> {
  const where = ids ? { id: { in: [...ids] } } : undefined;
  const products = await db.product.findMany({
    where,
    select: { id: true, name: true, brand: true, contentAmount: true, contentUnit: true, searchTerms: true },
  });
  const cache = new Map(
    (await db.productSearchTerms.findMany({
      where: ids ? { productId: { in: [...ids] } } : undefined,
      select: { productId: true, terms: true },
    })).map((r) => [r.productId, r.terms]),
  );
  const fixes = new Map((await db.searchTermOverride.findMany()).map((f) => [f.productMatchKey, f]));
  return products.map((p) => {
    const fix = fixes.get(matchKey(p));
    return { id: p.id, name: p.name, have: p.searchTerms, want: withFix(cache.get(p.id) ?? [], fix), fixed: Boolean(fix) };
  });
}

export const changed = (r: { have: string[]; want: string[] }) => JSON.stringify(r.have) !== JSON.stringify(r.want);

/**
 * Write each copy's `want` to Product.searchTerms. Sequential, one row at a time:
 * no parallel bursts at production. Raw SQL so Product.updatedAt (a Prisma
 * @updatedAt) stays as it was: only the search changes. The trigger in
 * prisma/search_setup.sql rebuilds searchWords.
 */
export async function writeCopies(rows: readonly TermsCopy[], onProgress?: (done: number) => void): Promise<number> {
  let done = 0;
  for (const r of rows) {
    await db.$executeRaw`UPDATE "Product" SET "searchTerms" = ${r.want} WHERE id = ${r.id}`;
    onProgress?.(++done);
  }
  return done;
}
