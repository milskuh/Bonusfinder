// src/lib/queries/favorites.ts
// The favorites list, with each product's cheapest deal you can buy now. Shared
// by GET /api/favorites (an account's favorites) and POST /api/products/lookup
// (a device's favorites, signed out), so the page shows both the same way.
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { timeframeWhere } from "./timeframe";

/**
 * The product fields the favorites page shows, with its cheapest running offer.
 * "current" timeframe (validFrom <= now AND validUntil >= now), so it is a deal
 * you can buy now, not a next-week offer already ingested.
 */
export function favoriteProductInclude(now: Date) {
  return {
    offers: {
      where: timeframeWhere("current", now),
      orderBy: { pricePerUnit: "asc" },
      take: 1,
      include: { supermarket: { select: { slug: true, name: true, logoUrl: true } } },
    },
  } satisfies Prisma.ProductInclude;
}

/**
 * These products in the order given, each with its cheapest running offer. Ids
 * of products that no longer exist are left out without a word (a merge of two
 * products can remove one; G1-03 will redirect them).
 */
export async function lookupFavoriteProducts(ids: readonly string[], now = new Date()) {
  if (ids.length === 0) return [];
  const products = await db.product.findMany({
    where: { id: { in: [...ids] } },
    include: favoriteProductInclude(now),
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  return ids.flatMap((id) => {
    const product = byId.get(id);
    return product ? [{ id, productId: id, product }] : [];
  });
}
