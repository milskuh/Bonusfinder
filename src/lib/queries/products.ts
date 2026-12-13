// src/lib/queries/products.ts
import { db } from "@/lib/db";
import type { SearchParams } from "@/lib/validation/filters";
import { allProductsScope, findProducts } from "./search";

const activeOfferInclude = {
  where: { validUntil: { gte: new Date() } },
  orderBy: { pricePerUnit: "asc" },
  include: { supermarket: { select: { slug: true, name: true, logoUrl: true } } },
} as const;

// The search index's copy of the terms is internal: the public product API keeps
// its shape.
const internalSearchFields = { searchTerms: true } as const;

export async function searchProducts({ q, page, pageSize }: SearchParams) {
  const offset = (page - 1) * pageSize;

  // The site's search (src/lib/queries/search.ts) over every product, on offer or
  // not: whole words of the search terms, name, English name and brand, highest
  // score first (search terms, then name, then brand only), then by id.
  const search = await findProducts(q, { scope: allProductsScope, limit: offset + pageSize });
  const ids = search.hits.slice(offset).map((h) => h.id);
  if (ids.length === 0) return { items: [], page, pageSize };

  const products = await db.product.findMany({
    where: { id: { in: ids } },
    omit: internalSearchFields,
    include: { offers: { ...activeOfferInclude, take: 1 } }, // goedkoopste actieve offer
  });

  // Herstel de relevantie-volgorde van de zoekopdracht.
  const order = new Map(ids.map((id, i) => [id, i]));
  products.sort((a, b) => order.get(a.id)! - order.get(b.id)!);

  return { items: products, page, pageSize };
}

export async function getProductById(id: string) {
  const product = await db.product.findUnique({
    where: { id },
    omit: internalSearchFields,
    include: {
      offers: activeOfferInclude, // alle actieve offers, goedkoopste eerst
      priceHistory: {
        orderBy: { recordedAt: "asc" },
        take: 365,
        select: { price: true, recordedAt: true, supermarketId: true, isOffer: true },
      },
    },
  });
  if (!product) return null;

  return { ...product, bestOffer: product.offers[0] ?? null };
}

export type ProductDetail = NonNullable<Awaited<ReturnType<typeof getProductById>>>;
