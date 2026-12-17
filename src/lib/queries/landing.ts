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
import { STORE_PAGES, dayNL, endDayNL, isSupermarket } from "@/lib/seo";
import { isLabelName } from "@/lib/offer-text";
import type { OfferListItem, OffersResponse } from "@/hooks/use-offers";
import { parseOfferFilters } from "@/lib/validation/filters";
import { FEED_PAGE_SIZE, heroQueries, toSearchParams, type HeroInitial, type OffersQuery } from "@/lib/offers-query";

const TTL_MS = 120_000;
/**
 * Candidates read for the biggest discount and the cheapest offer: the top one
 * can be a promo label instead of a product ("OP=OP SINT"), which the FAQ
 * can't use, so the first real product among these is taken.
 */
const EXTREME_CANDIDATES = 10;

interface Scope {
  supermarket?: string; // Supermarket.slug
  category?: Category;
}

/** getOffers result → the JSON shape /api/offers returns (Decimals as strings). */
function toResponse(page: unknown): OffersResponse {
  return JSON.parse(JSON.stringify(page)) as OffersResponse;
}

/**
 * Page `n` of a feed query, run on the server exactly as /api/offers runs it
 * for the browser, so it can seed the browser's cache for that query.
 */
async function pageOf(query: OffersQuery, n: number): Promise<OffersResponse> {
  const sp = toSearchParams(query);
  sp.set("page", String(n));
  return toResponse(await getOffers(parseOfferFilters(sp)));
}
const firstPageOf = (query: OffersQuery) => pageOf(query, 1);

/** Page `n` of a store/category page's feed (newest first, this week): /albert-heijn?pagina=n. */
export function getLandingFeedPage(scope: Scope, n: number): Promise<OffersResponse> {
  return pageOf(
    {
      sort: "newest",
      timeframe: "current",
      pageSize: FEED_PAGE_SIZE,
      supermarkets: scope.supermarket ? [scope.supermarket] : [],
      categories: scope.category ? [scope.category] : [],
    },
    n,
  );
}

/** The top-deals strip for a page's own filter (see heroQueries), rendered on the server. */
export async function getHeroInitial(scope: Scope): Promise<HeroInitial> {
  const q = heroQueries(scope.supermarket ? [scope.supermarket] : [], scope.category ? [scope.category] : []);
  if (scope.category) return { filtered: await firstPageOf(q.filtered) };
  const [fresh, drinks] = await Promise.all([firstPageOf(q.fresh), firstPageOf(q.drinks)]);
  return { fresh, drinks };
}

/** The home feed's first page: every store, newest first, this week. */
export function getHomeFirstPage(): Promise<OffersResponse> {
  return firstPageOf({ sort: "newest", timeframe: "current", pageSize: FEED_PAGE_SIZE });
}

/**
 * During `next build` (the home page is prerendered) a database error gives
 * `fallback`: the page then renders without that data until the next ISR
 * refresh. At runtime the error is thrown, so ISR keeps the last good page.
 */
export async function orBuildFallback<T>(work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (process.env.NEXT_PHASE !== "phase-production-build") throw err;
    console.warn("database unavailable during build, rendering without it", err);
    return fallback;
  }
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
  /**
   * When the offers on this page were last fetched (ISO): the latest scrape
   * among the stores that have offers here. Null until a scrape has recorded
   * it (Supermarket.lastScrapedAt).
   */
  updatedAt: string | null;
}

/**
 * Last successful scrape per store (Supermarket.slug → time). Empty when the
 * lastScrapedAt column isn't there yet (migration 20261209150000 not applied),
 * so the pages just leave the time out.
 */
export function getScrapeTimes(): Promise<Map<string, Date>> {
  return cached("landing:scrapeTimes", TTL_MS, async () => {
    try {
      const rows = await db.$queryRaw<Array<{ slug: string; at: Date | null }>>`
        SELECT "slug" AS slug, "lastScrapedAt" AS at FROM "Supermarket"`;
      return new Map(rows.filter((r) => r.at).map((r) => [r.slug, new Date(r.at!)]));
    } catch {
      return new Map();
    }
  });
}

/** The latest of the given stores' scrape times, as ISO; null if none is known. */
export function latestScrape(times: Map<string, Date>, slugs: string[]): string | null {
  const known = slugs.map((s) => times.get(s)).filter((d): d is Date => d != null);
  return known.length ? new Date(Math.max(...known.map((d) => d.getTime()))).toISOString() : null;
}

export interface NextWeekData {
  /** First feed page of next week's offers (newest first). */
  firstPage: OffersResponse;
  total: number;
  /** Most common validity window among next week's offers (YYYY-MM-DD). */
  usualFrom: string | null;
  usualUntil: string | null;
  /** When the store was last fetched (ISO). */
  updatedAt: string | null;
}

/** A store's offers that have not started yet: /albert-heijn/volgende-week. */
export function getNextWeekData(storeSlug: string): Promise<NextWeekData> {
  return cached(`landing:next:${storeSlug}`, TTL_MS, async () => {
    const now = new Date();
    const [firstPage, windows, times] = await Promise.all([
      pageOf(
        { sort: "newest", timeframe: "upcoming", pageSize: FEED_PAGE_SIZE, supermarkets: [storeSlug] },
        1,
      ),
      db.offer.findMany({
        where: { ...timeframeWhere("upcoming", now), supermarket: { slug: storeSlug } },
        select: { validFrom: true, validUntil: true },
        take: 2000,
      }),
      getScrapeTimes(),
    ]);
    return {
      firstPage,
      total: firstPage.total,
      usualFrom: mode(windows.map((w) => dayNL(w.validFrom))),
      usualUntil: mode(windows.map((w) => endDayNL(w.validUntil))),
      updatedAt: latestScrape(times, [storeSlug]),
    };
  });
}

/** One store's offers that have not started yet, for /volgende-week. */
export interface StoreUpcoming {
  /** Supermarket.slug. */
  slug: string;
  total: number;
  /** Most common validity window among them (YYYY-MM-DD). */
  usualFrom: string | null;
  usualUntil: string | null;
}

export interface NextWeekOverview {
  /** First feed page of every store's upcoming offers (newest first). */
  firstPage: OffersResponse;
  /** Per store with upcoming offers; stores without any are absent. */
  stores: StoreUpcoming[];
  /** When any store was last fetched (ISO). */
  updatedAt: string | null;
}

/** Every store's offers that have not started yet: /volgende-week. */
export function getNextWeekOverview(): Promise<NextWeekOverview> {
  return cached("landing:next:all", TTL_MS, async () => {
    const now = new Date();
    const [firstPage, windows, times] = await Promise.all([
      pageOf({ sort: "newest", timeframe: "upcoming", pageSize: FEED_PAGE_SIZE }, 1),
      db.offer.findMany({
        where: timeframeWhere("upcoming", now),
        select: { validFrom: true, validUntil: true, supermarket: { select: { slug: true } } },
        take: 5000,
      }),
      getScrapeTimes(),
    ]);
    const bySlug = new Map<string, Array<{ validFrom: Date; validUntil: Date }>>();
    for (const w of windows) {
      const list = bySlug.get(w.supermarket.slug);
      if (list) list.push(w);
      else bySlug.set(w.supermarket.slug, [w]);
    }
    return {
      firstPage,
      stores: [...bySlug].map(([slug, ws]) => ({
        slug,
        total: ws.length,
        usualFrom: mode(ws.map((w) => dayNL(w.validFrom))),
        usualUntil: mode(ws.map((w) => endDayNL(w.validUntil))),
      })),
      updatedAt: latestScrape(times, [...times.keys()]),
    };
  });
}

/** One store's row in a category page's comparison table (CategoryComparison). */
export interface StoreComparisonRow {
  /** Supermarket.slug. */
  slug: string;
  name: string;
  /** Current offers in the category. */
  count: number;
  /** Lowest sale price among them, in euros; promo labels ("OP=OP SINT") left out. */
  lowestPrice: number | null;
  /** Largest discount among them, in percent; promo labels left out. */
  biggestDiscount: number | null;
}

/**
 * Per store, this week's offers in a category: how many, the lowest sale price
 * and the largest discount (GSC indexing task I7, A5). Most offers first.
 */
export function getCategoryComparison(category: Category): Promise<StoreComparisonRow[]> {
  return cached(`landing:compare:${category}`, TTL_MS, async () => {
    const rows = await db.offer.findMany({
      where: { ...timeframeWhere("current", new Date()), ...scopeWhere({ category }) },
      select: {
        salePrice: true,
        discountPercent: true,
        product: { select: { name: true } },
        supermarket: { select: { slug: true, name: true } },
      },
      take: 5000,
    });
    const bySlug = new Map<string, StoreComparisonRow>();
    for (const o of rows) {
      const row = bySlug.get(o.supermarket.slug) ?? {
        slug: o.supermarket.slug,
        name: o.supermarket.name,
        count: 0,
        lowestPrice: null,
        biggestDiscount: null,
      };
      row.count++;
      if (!isLabelName(o.product.name)) {
        const price = o.salePrice != null ? Number(o.salePrice) : null;
        if (price != null && price > 0 && (row.lowestPrice == null || price < row.lowestPrice)) row.lowestPrice = price;
        const d = o.discountPercent;
        if (d != null && d > 0 && (row.biggestDiscount == null || d > row.biggestDiscount)) row.biggestDiscount = d;
      }
      bySlug.set(row.slug, row);
    }
    return [...bySlug.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "nl"));
  });
}

/** How many of this week's offers /<winkel>/volgende-week shows before next week's are online. */
export const NEXT_WEEK_PREVIEW = 8;

/**
 * A store's offers this week with the biggest discount, for
 * /albert-heijn/volgende-week before next week's offers are online. Without a
 * store: across the supermarkets (Gall & Gall left out), for /volgende-week.
 */
export function getTopThisWeek(storeSlug?: string): Promise<OffersResponse> {
  const supermarkets = storeSlug ? [storeSlug] : STORE_PAGES.filter(isSupermarket).map((s) => s.dbSlug);
  return cached(`landing:top:${storeSlug ?? "supermarkets"}`, TTL_MS, () =>
    pageOf({ sort: "discount", timeframe: "current", pageSize: NEXT_WEEK_PREVIEW, supermarkets }, 1),
  );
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
        // Not a group's lowest price ("Alle Santa Maria" from 0,64): the page
        // would name the whole group at its cheapest product's price.
        where: { ...current, salePrice: { not: null }, salePriceMax: null },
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

  const [stores, scrapeTimes] = await Promise.all([
    db.supermarket.findMany({
      where: { id: { in: storeGroups.map((g) => g.supermarketId) } },
      select: { id: true, slug: true, name: true },
    }),
    getScrapeTimes(),
  ]);
  const storeById = new Map(stores.map((s) => [s.id, s]));

  const topDiscount = topDiscounts.find((o) => !isLabelName(o.product.name));
  const cheapest = cheapests.find((o) => !isLabelName(o.product.name));

  const firstPage = toResponse(page);
  const byStore = storeGroups
    .map((g) => ({ ...storeById.get(g.supermarketId)!, count: g._count._all }))
    .filter((s) => s.slug)
    .sort((a, b) => b.count - a.count)
    .map(({ slug, name, count }) => ({ slug, name, count }));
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
    byStore,
    byCategory: categoryRows,
    updatedAt: latestScrape(
      scrapeTimes,
      scope.supermarket ? [scope.supermarket] : byStore.map((s) => s.slug),
    ),
  };
}

export type LastChanges = {
  /** Newest change over all current offers. */
  all: Date | null;
  byStore: Map<string, Date>;
  byCategory: Map<Category, Date>;
  /** Key: `${storeSlug}|${category}`. */
  byStoreCategory: Map<string, Date>;
};

/**
 * When the offers on each page last changed, for the sitemap's lastmod: the
 * newest moment an offer that runs now was added or started. It stays the
 * same between scrapes that find nothing new, and moves when a new offer
 * comes in or a new week's offers start. (Offers that ended and were pruned
 * leave no trace, so their removal alone doesn't move it.)
 */
export function getLastChanges(): Promise<LastChanges> {
  return cached("landing:lastChanges", TTL_MS, async () => {
    const now = new Date();
    const rows = await db.$queryRaw<Array<{ slug: string; category: Category; changed: Date }>>`
      SELECT s."slug" AS slug, p."category" AS category,
             max(greatest(o."createdAt", o."validFrom")) AS changed
      FROM "Offer" o JOIN "Product" p ON p.id = o."productId"
      JOIN "Supermarket" s ON s.id = o."supermarketId"
      WHERE o."validFrom" <= ${now} AND o."validUntil" >= ${now}
      GROUP BY 1, 2`;
    const later = (a: Date | undefined, b: Date) => (a && a > b ? a : b);
    const out: LastChanges = { all: null, byStore: new Map(), byCategory: new Map(), byStoreCategory: new Map() };
    for (const r of rows) {
      const d = new Date(r.changed);
      out.all = later(out.all ?? undefined, d);
      out.byStore.set(r.slug, later(out.byStore.get(r.slug), d));
      out.byCategory.set(r.category, later(out.byCategory.get(r.category), d));
      out.byStoreCategory.set(`${r.slug}|${r.category}`, d);
    }
    return out;
  });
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
