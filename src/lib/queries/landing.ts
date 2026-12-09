// src/lib/queries/landing.ts
// Data for the store/category feed pages (/albert-heijn, /alcohol,
// /albert-heijn/alcohol) and the browse links. The first page comes from
// getOffers() with the feed's own default query (newest first, this week, 24
// per page), so it seeds the interactive feed and puts the offers in the HTML.
// The small aggregates (counts, dates, extremes) feed the FAQ and structured
// data. Everything is cached like the feed.
import type { Category } from "@prisma/client";
import { db } from "@/lib/db";
import { cached } from "@/lib/cache";
import { getOffers } from "./offers";
import { timeframeWhere } from "./timeframe";
import { dayNL, endDayNL } from "@/lib/seo";
import { isLabelName } from "@/lib/offer-text";
import type { OfferIndexSource } from "@/lib/offer-index";
import type { OfferListItem, OffersResponse } from "@/hooks/use-offers";

const TTL_MS = 120_000;
/**
 * Candidates read for the biggest discount and the cheapest offer: the top one
 * can be a promo label instead of a product ("OP=OP SINT"), which the FAQ
 * can't use, so the first real product among these is taken.
 */
const EXTREME_CANDIDATES = 10;
/** Must match PAGE_SIZE in offers-feed.tsx: the first page seeds the feed's cache. */
export const FEED_PAGE_SIZE = 24;

interface Scope {
  supermarket?: string; // Supermarket.slug
  category?: Category;
}

/** getOffers result → the JSON shape /api/offers returns (Decimals as strings). */
function toResponse(page: unknown): OffersResponse {
  return JSON.parse(JSON.stringify(page)) as OffersResponse;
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
  /** First feed page (newest first): seeds the feed and the structured data. */
  firstPage: OffersResponse;
  offers: OfferListItem[];
  total: number;
  upcomingTotal: number;
  /** Most common validity window among current offers (YYYY-MM-DD). */
  usualFrom: string | null;
  usualUntil: string | null;
  biggestDiscount: {
    name: string;
    store: string;
    percent: number;
    salePrice: number | null;
    originalPrice: number | null;
    /** Last valid day, YYYY-MM-DD in Dutch time. */
    until: string;
  } | null;
  cheapest: { name: string; store: string; price: number; offerText: string | null } | null;
  byStore: Array<{ slug: string; name: string; count: number }>;
  byCategory: Array<{ category: Category; count: number }>;
}

export function getLandingData(scope: Scope): Promise<LandingData> {
  return cached(`landing:${JSON.stringify(scope)}`, TTL_MS, () => loadLanding(scope));
}

async function loadLanding(scope: Scope): Promise<LandingData> {
  const now = new Date();
  const current = { ...timeframeWhere("current", now), ...scopeWhere(scope) };

  const [page, upcomingTotal, windows, topDiscounts, cheapests, storeGroups, categoryRows] =
    await Promise.all([
      getOffers({
        supermarkets: scope.supermarket ? [scope.supermarket] : undefined,
        categories: scope.category ? [scope.category] : undefined,
        timeframe: "current",
        sort: "newest",
        page: 1,
        pageSize: FEED_PAGE_SIZE,
      }),
      db.offer.count({ where: { ...timeframeWhere("upcoming", now), ...scopeWhere(scope) } }),
      db.offer.findMany({ where: current, select: { validFrom: true, validUntil: true }, take: 2000 }),
      db.offer.findMany({
        where: { ...current, discountPercent: { not: null } },
        orderBy: [{ discountPercent: "desc" }, { id: "asc" }],
        take: EXTREME_CANDIDATES,
        select: {
          discountPercent: true,
          salePrice: true,
          originalPrice: true,
          validUntil: true,
          product: { select: { name: true } },
          supermarket: { select: { name: true } },
        },
      }),
      db.offer.findMany({
        where: { ...current, salePrice: { not: null } },
        orderBy: [{ salePrice: "asc" }, { id: "asc" }],
        take: EXTREME_CANDIDATES,
        select: {
          salePrice: true,
          offerText: true,
          product: { select: { name: true } },
          supermarket: { select: { name: true } },
        },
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

  const topDiscount = topDiscounts.find((o) => !isLabelName(o.product.name));
  const cheapest = cheapests.find((o) => !isLabelName(o.product.name));

  const firstPage = toResponse(page);
  return {
    firstPage,
    offers: firstPage.items,
    total: page.total,
    upcomingTotal,
    usualFrom: mode(windows.map((w) => dayNL(w.validFrom))),
    usualUntil: mode(windows.map((w) => endDayNL(w.validUntil))),
    biggestDiscount:
      topDiscount?.discountPercent != null
        ? {
            name: topDiscount.product.name,
            store: topDiscount.supermarket.name,
            percent: topDiscount.discountPercent,
            salePrice: topDiscount.salePrice != null ? Number(topDiscount.salePrice) : null,
            originalPrice: topDiscount.originalPrice != null ? Number(topDiscount.originalPrice) : null,
            until: endDayNL(topDiscount.validUntil),
          }
        : null,
    cheapest:
      cheapest?.salePrice != null
        ? {
            name: cheapest.product.name,
            store: cheapest.supermarket.name,
            price: Number(cheapest.salePrice),
            offerText: cheapest.offerText,
          }
        : null,
    byStore: storeGroups
      .map((g) => ({ ...storeById.get(g.supermarketId)!, count: g._count._all }))
      .filter((s) => s.slug)
      .sort((a, b) => b.count - a.count)
      .map(({ slug, name, count }) => ({ slug, name, count })),
    byCategory: categoryRows,
  };
}

/**
 * Upper bound for the every-offer list on a store or category page. Far above
 * the largest page (about 300 current offers on /albert-heijn in December
 * 2026); it only keeps a runaway scope from building a huge page.
 */
export const OFFER_INDEX_MAX = 1000;

/**
 * Every current offer of a store/category page, for the list in the HTML
 * (components/seo/offer-index.tsx). Same "this week" rule and scope as the
 * feed's first page, so its length equals `LandingData.total` (up to
 * OFFER_INDEX_MAX). Only the columns the list shows are read.
 */
export function getLandingOfferIndex(scope: Scope): Promise<OfferIndexSource[]> {
  return cached(`landing-index:${JSON.stringify(scope)}`, TTL_MS, async () => {
    const rows = await db.offer.findMany({
      where: { ...timeframeWhere("current", new Date()), ...scopeWhere(scope) },
      orderBy: { id: "asc" },
      take: OFFER_INDEX_MAX,
      select: {
        id: true,
        offerText: true,
        discountPercent: true,
        salePrice: true,
        originalPrice: true,
        validUntil: true,
        product: { select: { name: true } },
        supermarket: { select: { name: true } },
      },
    });
    return rows.map((o) => ({
      id: o.id,
      productName: o.product.name,
      storeName: o.supermarket.name,
      offerText: o.offerText,
      discountPercent: o.discountPercent,
      salePrice: o.salePrice != null ? Number(o.salePrice) : null,
      originalPrice: o.originalPrice != null ? Number(o.originalPrice) : null,
      validUntil: o.validUntil,
    }));
  });
}

/**
 * The home page feed's first page (newest first, this week, no filter), fetched
 * on the server so the home page HTML has offers in it. The home page is
 * prerendered during `next build`: a database error there gives no first page
 * (the feed then loads client-side, as before) instead of failing the deploy.
 * At runtime an error still throws, so ISR keeps serving the last good page.
 */
export async function getHomeFirstPage(): Promise<OffersResponse | undefined> {
  try {
    const page = await getOffers({ timeframe: "current", sort: "newest", page: 1, pageSize: FEED_PAGE_SIZE });
    return toResponse(page);
  } catch (err) {
    if (process.env.NEXT_PHASE !== "phase-production-build") throw err;
    console.warn("getHomeFirstPage: database unavailable during build, rendering the feed without offers");
    return undefined;
  }
}

type BrowseCounts = {
  byStore: Map<string, number>;
  byCategory: Map<Category, number>;
  /** Key: `${storeSlug}|${category}`. */
  byStoreCategory: Map<string, number>;
};

/**
 * Current-offer counts per store, per category and per store × category.
 * During `next build` (home and /aanbiedingen are prerendered) a database error
 * gives empty counts instead of failing the deploy: the pages then list their
 * links without numbers until the next ISR refresh. At runtime an error still
 * throws, so ISR keeps serving the last good page.
 */
export async function getBrowseCounts(): Promise<BrowseCounts> {
  try {
    return await browseCounts();
  } catch (err) {
    if (process.env.NEXT_PHASE !== "phase-production-build") throw err;
    console.warn("getBrowseCounts: database unavailable during build, rendering without counts");
    return { byStore: new Map(), byCategory: new Map(), byStoreCategory: new Map() };
  }
}

function browseCounts(): Promise<BrowseCounts> {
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
    /** Key: `${storeSlug}|${category}`. */
    const byStoreCategory = new Map<string, number>();
    for (const r of rows) {
      byStore.set(r.slug, (byStore.get(r.slug) ?? 0) + r.count);
      byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + r.count);
      byStoreCategory.set(`${r.slug}|${r.category}`, r.count);
    }
    return { byStore, byCategory, byStoreCategory };
  });
}
