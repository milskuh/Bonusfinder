// src/scrapers/size-change.ts
// Recognises a deal whose pack size changed between scrapes, so persist.ts keeps
// it on the product it already had instead of creating a second one.
//
// Why: the pack size is part of the product match key (product-match.ts), and
// some stores send it inconsistently. Aldi's size is worked out from the price
// per kg or litre, which its feed sometimes sends and sometimes leaves out. On
// 9 December 2026 Aldi started sending it for many deals, so 73 deals got a new
// match key. The scrape created a new, untranslated product for each, and the
// old offer stayed on the site until it expired: the same deal showed twice.
//
// The rule, kept strict because a wrong match would put one deal on another
// product: a scraped offer that matched no product by key takes over a product
// when this store still has a running offer for it with the same name, brand,
// weekly ad and sale price, that product matched no scraped offer by key, and it
// is not on offer at another store. Every group must be one to one: when two
// scraped offers or two products share the same name, brand, week and price,
// nothing is matched, since there is no telling which is which.
//
// Pure and DB-free so the rule is unit-tested; persist.ts builds the inputs.
import { isoWeekKey } from "./offer-plan";

export interface SizeChangeDeal {
  name: string;
  brand: string | null;
  /** Sale price in euros, or null for price-less promos. */
  salePrice: number | null;
  validFrom: Date;
}

/** A still-running offer of this store whose product could be taken over. */
export interface SizeChangeCandidate extends SizeChangeDeal {
  productId: string;
}

const text = (s: string | null) => (s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

/** Same store assumed: the weekly ad, name, brand and price of one deal. */
export function dealKey(d: SizeChangeDeal): string {
  return [
    isoWeekKey(d.validFrom),
    text(d.name),
    text(d.brand),
    d.salePrice == null ? "" : d.salePrice.toFixed(2),
  ].join("::");
}

/**
 * For each scraped offer (by index) that should take over an existing product,
 * that product's id. `incoming` holds null for offers already matched by key.
 */
export function matchSizeChanges(
  incoming: (SizeChangeDeal | null)[],
  candidates: SizeChangeCandidate[],
): Map<number, string> {
  const offersByKey = new Map<string, number[]>();
  incoming.forEach((d, i) => {
    if (!d) return;
    const k = dealKey(d);
    offersByKey.set(k, [...(offersByKey.get(k) ?? []), i]);
  });
  const productsByKey = new Map<string, Set<string>>();
  for (const c of candidates) {
    const k = dealKey(c);
    productsByKey.set(k, (productsByKey.get(k) ?? new Set()).add(c.productId));
  }

  const result = new Map<number, string>();
  const taken = new Set<string>();
  for (const [k, indexes] of offersByKey) {
    const products = productsByKey.get(k);
    if (indexes.length !== 1 || products?.size !== 1) continue;
    const [productId] = products;
    // A product with running offers in two weeks can show up under two keys.
    if (taken.has(productId)) continue;
    taken.add(productId);
    result.set(indexes[0], productId);
  }
  return result;
}
