// src/scrapers/deal-archive.ts
// What persist.ts keeps of an offer that has ended. Step 4 of persist.ts deletes
// a store's offers once they are past their validUntil; just before, in the same
// transaction, it writes them to DealArchive with the rows this module builds.
//
// One archive row per Offer row, under the Offer's own id:
//   * the number archived always equals the number deleted, so the run's log
//     line can be checked against the table;
//   * a run that is retried after a failure writes nothing twice
//     (createMany skipDuplicates).
// Offer has no unique key on (product, store, validFrom): a store can run two
// offers on one product from the same day (Hoogvliet San Pellegrino "per blik"
// and "per pak"). Counting how often a product was on offer must therefore
// count distinct (productId, supermarketId, validFrom), not archive rows.
//
// Kept database-free so the mapping can be unit-tested (deal-archive.test.ts).
import type { Prisma } from "@prisma/client";

/** The Offer columns the archive keeps; persist.ts reads expired offers with it. */
export const ARCHIVED_OFFER_FIELDS = {
  id: true,
  productId: true,
  supermarketId: true,
  salePrice: true,
  originalPrice: true,
  salePriceMax: true,
  originalPriceMax: true,
  discountPercent: true,
  offerText: true,
  dealKind: true,
  dealMinQuantity: true,
  itemPrice: true,
  pricePerUnit: true,
  pricePerUnitOf: true,
  validFrom: true,
  validUntil: true,
  createdAt: true,
} as const satisfies Prisma.OfferSelect;

export type ExpiredOffer = Prisma.OfferGetPayload<{ select: typeof ARCHIVED_OFFER_FIELDS }>;

/**
 * The archive rows for offers persist.ts is about to delete: each offer's last
 * stored values as they are, its planned run (validFrom, validUntil) and when it
 * was first stored. An offer that left the ad early was kept until its end date,
 * so validUntil is the planned end, not the day it disappeared.
 */
export function archiveRows(expired: readonly ExpiredOffer[]): Prisma.DealArchiveCreateManyInput[] {
  return expired.map(({ createdAt, ...offer }) => ({ ...offer, firstSeenAt: createdAt }));
}
