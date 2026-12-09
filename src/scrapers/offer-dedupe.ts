// src/scrapers/offer-dedupe.ts
// Finds offers that are stored twice: the same store, product, weekly ad (Dutch
// ISO week of validFrom), promo label and sale price. Before isoWeekKey read the
// Dutch calendar day, a scrape on the UTC runner could insert a second row for an
// offer already stored with other midnight timestamps (see offer-plan.ts). The
// feed, the counts and the FAQ then showed that offer twice.
//
// Pure and DB-free so the rule is unit-tested; dedupe-offers.ts runs it.
import { isoWeekKey } from "./offer-plan";

export interface DedupeCandidate {
  id: string;
  supermarketId: string;
  productId: string;
  offerText: string | null;
  /** Sale price as stored (Decimal as string), or null. */
  salePrice: string | null;
  validFrom: Date;
  createdAt: Date;
}

export interface DuplicateGroup {
  /** The row that stays: the most recently created, which the scraper now updates. */
  keep: DedupeCandidate;
  /** The other rows for the same offer. */
  remove: DedupeCandidate[];
}

const groupKey = (o: DedupeCandidate) =>
  [o.supermarketId, o.productId, isoWeekKey(o.validFrom), o.offerText ?? "", o.salePrice ?? ""].join("::");

/** Groups of two or more rows that are the same offer. Rows in no group are left alone. */
export function findDuplicateOffers(offers: DedupeCandidate[]): DuplicateGroup[] {
  const groups = new Map<string, DedupeCandidate[]>();
  for (const o of offers) {
    const k = groupKey(o);
    const list = groups.get(k);
    if (list) list.push(o);
    else groups.set(k, [o]);
  }
  const result: DuplicateGroup[] = [];
  for (const rows of groups.values()) {
    if (rows.length < 2) continue;
    const sorted = [...rows].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id),
    );
    result.push({ keep: sorted[0], remove: sorted.slice(1) });
  }
  return result;
}
