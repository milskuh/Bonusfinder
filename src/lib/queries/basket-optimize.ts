// src/lib/queries/basket-optimize.ts
// Thin DB wrapper around the pure optimizeBasket(): loads the basket (a user's
// stored one, or a signed-out visitor's lines from the request) and the
// *currently valid* offers for those products (reusing the feed's exact
// current-timeframe predicate — not a re-implementation), converts Decimal euros
// to integer cents, and hands plain data to the pure optimiser. All DB access
// lives here; none in basket.ts, so the optimiser stays unit-testable without a
// database.
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { timeframeWhere } from "./timeframe";
import { optimizeBasket, type BasketLine, type BasketOffer } from "./basket";

/** Prisma Decimal euros → integer cents (avoids floating-point euro drift). */
const toCents = (d: Prisma.Decimal | null): number | null =>
  d == null ? null : Math.round(Number(d) * 100);

const productSelect = {
  select: { id: true, name: true, nameEn: true, nameBrand: true, brand: true, imageUrl: true },
} as const;

/** Optimise the signed-in user's stored basket against currently active offers. */
export async function optimizeUserBasket(userId: string, now: Date = new Date()) {
  const items = await db.basketItem.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: { product: productSelect },
  });
  return optimizeItems(items, now);
}

/**
 * Optimise a basket that isn't stored: a signed-out visitor's lines, kept in the
 * browser (src/lib/local-basket.ts). Lines for products that no longer exist are
 * left out without a word (a merge of two products can remove one).
 */
export async function optimizeBasketLines(
  lines: ReadonlyArray<{ productId: string; quantity: number }>,
  now: Date = new Date(),
) {
  const products = lines.length
    ? await db.product.findMany({
        where: { id: { in: lines.map((l) => l.productId) } },
        ...productSelect,
      })
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));
  const items = lines.flatMap((l) => {
    const product = byId.get(l.productId);
    return product ? [{ productId: l.productId, quantity: l.quantity, product }] : [];
  });
  return optimizeItems(items, now);
}

async function optimizeItems(
  items: Array<{ productId: string; quantity: number; product: BasketLine["product"] }>,
  now: Date,
) {
  const productIds = items.map((i) => i.productId);
  // Currently valid offers for exactly the basket's products, grouped (in the
  // pure fn) by product + supermarket. Includes price-less promos so they can be
  // surfaced. Uses the "current" timeframe predicate (validFrom <= now AND
  // validUntil >= now) so next-week offers already ingested into the DB are not
  // priced as things you can buy right now.
  const offers = productIds.length
    ? await db.offer.findMany({
        where: { productId: { in: productIds }, ...timeframeWhere("current", now) },
        select: {
          productId: true,
          salePrice: true,
          offerText: true,
          supermarket: { select: { slug: true, name: true, logoUrl: true } },
        },
      })
    : [];

  const lines: BasketLine[] = items.map((i) => ({
    productId: i.productId,
    quantity: i.quantity,
    product: i.product,
  }));

  const shaped: BasketOffer[] = offers.map((o) => ({
    productId: o.productId,
    supermarket: o.supermarket,
    salePriceCents: toCents(o.salePrice),
    offerText: o.offerText,
  }));

  return optimizeBasket(lines, shaped);
}
