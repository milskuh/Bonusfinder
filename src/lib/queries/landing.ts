// src/lib/queries/landing.ts
// Data for the indexable landing pages (/aanbiedingen/<winkel>,
// /aanbiedingen/categorie/<categorie>) and the home page's browse links. The
// offer grid reuses getOffers() — the exact query behind the feed — so a landing
// page shows the same deals, ordering and "beste deal" badges as the site. The
// small aggregates (counts, dates, extremes) feed the intro text, FAQ and
// structured data. Everything is cached like the feed.
import type { Category } from "@prisma/client";
import { db } from "@/lib/db";
import { cached } from "@/lib/cache";
import { getOffers } from "./offers";
import { timeframeWhere } from "./timeframe";
import { dayNL, endDayNL } from "@/lib/seo";
import type { OfferListItem } from "@/hooks/use-offers";

const TTL_MS = 120_000;
/** Offers shown on a landing page; the full, filterable list is one click away. */
export const LANDING_OFFERS = 48;

interface Scope {
  supermarket?: string; // Supermarket.slug
  category?: Category;
}

/** getOffers rows → the JSON shape client components (OfferCard) expect. */
function toListItems(items: unknown): OfferListItem[] {
  return JSON.parse(JSON.stringify(items)) as OfferListItem[];
}

const scopeWhere = (s: Scope) => ({
  ...(s.supermarket && { supermarket: { slug: s.supermarket } }),
  ...(s.category && { product: { category: s.category } }),
});

/** Most frequent value — the "week" most of a scope's offers run in. */
function mode(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return best;
}

export interface LandingData {
  offers: OfferListItem[];
  total: number;
  upcomingTotal: number;
  /** Most common validity window among current offers (YYYY-MM-DD). */
  usualFrom: string | null;
  usualUntil: string | null;
  biggestDiscount: { name: string; store: string; percent: number } | null;
  cheapest: { name: string; store: string; price: number } | null;
  byStore: Array<{ slug: string; name: string; count: number }>;
  byCategory: Array<{ category: Category; count: number }>;
}

export function getLandingData(scope: Scope): Promise<LandingData> {
  return cached(`landing:${JSON.stringify(scope)}`, TTL_MS, () => loadLanding(scope));
}

async function loadLanding(scope: Scope): Promise<LandingData> {
  const now = new Date();
  const current = { ...timeframeWhere("current", now), ...scopeWhere(scope) };

  const [page, upcomingTotal, windows, topDiscount, cheapest, storeGroups, categoryRows] =
    await Promise.all([
      getOffers({
        supermarkets: scope.supermarket ? [scope.supermarket] : undefined,
        categories: scope.category ? [scope.category] : undefined,
        timeframe: "current",
        sort: "discount",
        page: 1,
        pageSize: LANDING_OFFERS,
      }),
      db.offer.count({ where: { ...timeframeWhere("upcoming", now), ...scopeWhere(scope) } }),
      db.offer.findMany({ where: current, select: { validFrom: true, validUntil: true }, take: 2000 }),
      db.offer.findFirst({
        where: { ...current, discountPercent: { not: null } },
        orderBy: [{ discountPercent: "desc" }, { id: "asc" }],
        select: { discountPercent: true, product: { select: { name: true } }, supermarket: { select: { name: true } } },
      }),
      db.offer.findFirst({
        where: { ...current, salePrice: { not: null } },
        orderBy: [{ salePrice: "asc" }, { id: "asc" }],
        select: { salePrice: true, product: { select: { name: true } }, supermarket: { select: { name: true } } },
      }),
      db.offer.groupBy({ by: ["supermarketId"], where: current, _count: { _all: true } }),
      db.$queryRaw<Array<{ category: Category; count: number }>>`
        SELECT p."category" AS category, count(*)::int AS count
        FROM "Offer" o JOIN "Product" p ON p.id = o."productId"
        JOIN "Supermarket" s ON s.id = o."supermarketId"
        WHERE o."validFrom" <= ${now} AND o."validUntil" >= ${now}
          AND (${scope.supermarket ?? null}::text IS NULL OR s."slug" = ${scope.supermarket ?? null})
          AND (${scope.category ?? null}::text IS NULL OR p."category"::text = ${scope.category ?? null})
        GROUP BY 1 ORDER BY 2 DESC`,
    ]);

  const stores = await db.supermarket.findMany({
    where: { id: { in: storeGroups.map((g) => g.supermarketId) } },
    select: { id: true, slug: true, name: true },
  });
  const storeById = new Map(stores.map((s) => [s.id, s]));

  return {
    offers: toListItems(page.items),
    total: page.total,
    upcomingTotal,
    usualFrom: mode(windows.map((w) => dayNL(w.validFrom))),
    usualUntil: mode(windows.map((w) => endDayNL(w.validUntil))),
    biggestDiscount:
      topDiscount?.discountPercent != null
        ? { name: topDiscount.product.name, store: topDiscount.supermarket.name, percent: topDiscount.discountPercent }
        : null,
    cheapest:
      cheapest?.salePrice != null
        ? { name: cheapest.product.name, store: cheapest.supermarket.name, price: Number(cheapest.salePrice) }
        : null,
    byStore: storeGroups
      .map((g) => ({ ...storeById.get(g.supermarketId)!, count: g._count._all }))
      .filter((s) => s.slug)
      .sort((a, b) => b.count - a.count)
      .map(({ slug, name, count }) => ({ slug, name, count })),
    byCategory: categoryRows,
  };
}

/** Current-offer counts per store and per category, for the home page's browse links. */
export function getBrowseCounts() {
  return cached("landing:browse", TTL_MS, async () => {
    const now = new Date();
    const rows = await db.$queryRaw<Array<{ slug: string; category: Category; count: number }>>`
      SELECT s."slug" AS slug, p."category" AS category, count(*)::int AS count
      FROM "Offer" o JOIN "Product" p ON p.id = o."productId"
      JOIN "Supermarket" s ON s.id = o."supermarketId"
      WHERE o."validFrom" <= ${now} AND o."validUntil" >= ${now}
      GROUP BY 1, 2`;
    const byStore = new Map<string, number>();
    const byCategory = new Map<Category, number>();
    for (const r of rows) {
      byStore.set(r.slug, (byStore.get(r.slug) ?? 0) + r.count);
      byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + r.count);
    }
    return { byStore, byCategory };
  });
}
