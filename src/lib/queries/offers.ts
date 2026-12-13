// src/lib/queries/offers.ts
import { Prisma, Category } from "@prisma/client";
import { db } from "@/lib/db";
import { cached } from "@/lib/cache";
import type { OfferFilters, OfferSort } from "@/lib/validation/filters";
import { FOOD_CATEGORIES, NONFOOD_CATEGORIES } from "@/lib/categories";
import { timeframeWhere } from "./timeframe";
import { findProducts, onOfferScope } from "./search";
import { groupByScore, sliceRegions } from "@/lib/search/query";
import { cheaperLater, type LaterOffer } from "@/lib/cheaper-later";
import { historyNote, LOOKBACK_DAYS, type HistoryPoint } from "@/lib/history-note";
import { packSizes, unitPriceRange } from "@/lib/pack-sizes";
import { isoWeekKey } from "@/scrapers/offer-plan";

// How long a computed feed page stays served from the in-process cache. Offers
// only change on an ingest run, so this is comfortably within the CDN's
// s-maxage=300 on /api/offers; it mainly coalesces concurrent identical requests
// and keeps hot filter combos off the single pooled DB connection.
const OFFERS_TTL_MS = 120_000;

// Stable cache key: sort array-valued filters so equivalent requests in any order
// hit the same entry.
function offersCacheKey(f: OfferFilters): string {
  const sortArr = (a?: string[]) => (a ? [...a].sort() : undefined);
  return JSON.stringify({
    q: f.q,
    supermarkets: sortArr(f.supermarkets),
    categories: sortArr(f.categories),
    subcategories: sortArr(f.subcategories),
    brands: sortArr(f.brands),
    priceMin: f.priceMin,
    priceMax: f.priceMax,
    discountMin: f.discountMin,
    expiringToday: f.expiringToday,
    timeframe: f.timeframe,
    sort: f.sort,
    page: f.page,
    pageSize: f.pageSize,
  });
}

// The active-offer predicate: an offer is active while `now` is on or before its
// validUntil. Exported so other queries (e.g. the basket optimiser) filter by the
// exact same rule instead of re-implementing it. NB: the offer *feed* uses
// timeframeWhere (which also gates validFrom) so it can show this week vs. next
// week; this looser rule stays for the basket/favourites, whose behaviour is
// unchanged for now.
export const activeOfferWhere = (now: Date): Prisma.OfferWhereInput => ({
  validUntil: { gte: now },
});

// Every sort ends with a unique `id` tiebreaker. Without it, offset pagination
// (skip/take) over rows that share a sort value is non-deterministic: many
// offers carry the same createdAt (one ingest run), so consecutive pages could
// return overlapping rows → duplicate ids on the client → a corrupted infinite
// feed. The id tiebreaker gives each sort a total order, so pages never overlap.
const orderByMap: Record<OfferSort, Prisma.OfferOrderByWithRelationInput[]> = {
  // Within a region this is still newest-first; but shoppers land expecting
  // groceries, so the "newest" feed is served in two regions — food/drink first,
  // then non-food — each ordered by this clause (see getOffersFromDb). The other
  // sorts use their orderBy directly, unpartitioned.
  newest: [{ createdAt: "desc" }, { id: "asc" }],
  // discountPercent is nullable (deals like "1+1 gratis" have none) — keep those
  // out of the top of the "highest discount" sort.
  discount: [{ discountPercent: { sort: "desc", nulls: "last" } }, { id: "asc" }],
  // One item's price, so "2 voor 5,00" sorts at 2,50 (src/lib/deal.ts); then the
  // sale price, for offers scraped before itemPrice existed.
  price: [
    { itemPrice: { sort: "asc", nulls: "last" } },
    { salePrice: { sort: "asc", nulls: "last" } },
    { id: "asc" },
  ],
  unitPrice: [{ pricePerUnit: { sort: "asc", nulls: "last" } }, { id: "asc" }],
};

function endOfToday(): Date {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
}

// The relations every feed card needs, defined once so the single-region path
// and the two-region "newest" path (food-first) return identically-shaped rows.
const offerInclude = {
  supermarket: { select: { slug: true, name: true, logoUrl: true } },
  product: {
    select: {
      id: true,
      name: true,
      nameEn: true,
      nameBrand: true,
      brand: true,
      imageUrl: true,
      url: true,
      category: true,
      subcategory: true,
      contentAmount: true,
      contentUnit: true,
      // The store's size text, for the unit-price range (src/lib/pack-sizes.ts);
      // read here, left out of the response.
      description: true,
    },
  },
} satisfies Prisma.OfferInclude;

type OfferRow = Prisma.OfferGetPayload<{ include: typeof offerInclude }>;

export async function getOffers(filters: OfferFilters) {
  // Coalesce concurrent identical requests into one DB round-trip and serve hot
  // combos from memory for OFFERS_TTL_MS. See lib/cache.ts for the rationale.
  return cached(offersCacheKey(filters), OFFERS_TTL_MS, () => getOffersFromDb(filters));
}

async function getOffersFromDb(filters: OfferFilters) {
  const now = new Date();

  const where: Prisma.OfferWhereInput = {
    // Timeframe: 'current' (default, unchanged feed behaviour) of 'upcoming'
    // (volgende week — nog niet gestarte aanbiedingen). Zie lib/queries/timeframe.
    ...timeframeWhere(filters.timeframe, now),
    ...(filters.supermarkets && {
      supermarket: { slug: { in: filters.supermarkets } },
    }),
    ...(filters.priceMin != null || filters.priceMax != null
      ? { salePrice: { gte: filters.priceMin, lte: filters.priceMax } }
      : {}),
    ...(filters.discountMin != null && {
      discountPercent: { gte: filters.discountMin },
    }),
    // "Loopt vandaag af" overschrijft de default validUntil met een venster.
    ...(filters.expiringToday && { validUntil: { gte: now, lte: endOfToday() } }),
    product: {
      ...(filters.categories && { category: { in: filters.categories } }),
      ...(filters.subcategories && { subcategory: { in: filters.subcategories } }),
      ...(filters.brands && { brand: { in: filters.brands } }),
    },
  };

  // Free-text search (SEARCH_REDESIGN.md §4.3, src/lib/queries/search.ts): whole
  // words of the product's search terms, name, English name and brand, among the
  // products with an offer that hasn't ended. The matching product ids join the
  // other filters, so `q` COMBINES with the category, price and discount filters,
  // the sort and the paging. No match → empty set → empty feed.
  let scoreGroups: string[][] | null = null;
  if (filters.q) {
    const search = await findProducts(filters.q, { scope: onOfferScope(now) });
    where.productId = { in: search.hits.map((h) => h.id) };
    // D2: on the default sort a search is ordered by relevance (score), and
    // within a score by the feed's own order. An explicit sort keeps its order.
    if (filters.sort === "newest") scoreGroups = groupByScore(search.hits);
  }

  const skip = (filters.page - 1) * filters.pageSize;
  const take = filters.pageSize;

  let total: number;
  let offers: OfferRow[];

  if (filters.sort === "newest") {
    // Food-first "newest": conceptually one list of all matching offers with the
    // food/drink ones (newest-first) ahead of the non-food ones (newest-first).
    // We serve that by treating the feed as consecutive regions and slicing the
    // requested page across the boundaries. Region membership just narrows the
    // existing `where`, so every other filter (store, price, search, timeframe…)
    // still applies unchanged and there's one source of truth for it.
    //
    // A search adds one level above that: one pair of regions (food, non-food)
    // per score, highest score first.
    //
    // If the user has picked categories, intersect each region with that
    // selection — a food-only selection then degrades to a single region, and a
    // non-food-only selection to the other, both still correct.
    const foodCats = filters.categories
      ? filters.categories.filter((c) => FOOD_CATEGORIES.includes(c))
      : FOOD_CATEGORIES;
    const nonFoodCats = filters.categories
      ? filters.categories.filter((c) => NONFOOD_CATEGORIES.includes(c))
      : NONFOOD_CATEGORIES;

    // Restrict `where` to one region. `where.product` is a plain object literal we
    // built above, so spreading it and overriding `category` is safe; the region
    // list is already a subset of any user-selected categories. A score group's
    // ids are a subset of the search's.
    const regionWhere = (cats: Category[], ids?: string[]): Prisma.OfferWhereInput => ({
      ...where,
      ...(ids && { productId: { in: ids } }),
      product: { ...(where.product as Prisma.ProductWhereInput), category: { in: cats } },
    });
    const regions = (scoreGroups ?? [undefined]).flatMap((ids) => [regionWhere(foodCats, ids), regionWhere(nonFoodCats, ids)]);

    // Count the whole result (unchanged total → pageCount/infinite-scroll behave
    // as before) and every region but the last, which fixes where the boundaries
    // fall; the last region is the rest. Kept in one transaction so the counts
    // see a consistent snapshot.
    const [fullTotal, ...counts] = await db.$transaction([
      db.offer.count({ where }),
      ...regions.slice(0, -1).map((r) => db.offer.count({ where: r })),
    ]);
    total = fullTotal;
    const sizes = [...counts, Math.max(0, fullTotal - counts.reduce((a, b) => a + b, 0))];

    const parts = await Promise.all(
      sliceRegions(sizes, skip, take).map((s) =>
        db.offer.findMany({
          where: regions[s.region],
          orderBy: orderByMap.newest,
          skip: s.skip,
          take: s.take,
          include: offerInclude,
        }),
      ),
    );
    offers = parts.flat();
  } else {
    const [fullTotal, rows] = await db.$transaction([
      db.offer.count({ where }),
      db.offer.findMany({
        where,
        orderBy: orderByMap[filters.sort],
        skip,
        take,
        include: offerInclude,
      }),
    ]);
    total = fullTotal;
    offers = rows;
  }

  // Beste deal = laagste pricePerUnit onder alle offers van dat product BINNEN
  // hetzelfde tijdvenster (dus niet beperkt tot de huidige pagina, en niet
  // vergeleken over 'deze week' vs 'volgende week' heen).
  // "Beste deal" marks the few biggest discounts in each category this week, so
  // the badge stays scarce and meaningful. The previous rule (cheapest per-unit
  // price for a product) sat on nearly every card, because almost every product
  // has a single weekly offer and is therefore trivially the cheapest offer of
  // itself. Instead we rank every timeframe offer by discount within its category
  // and take the top few — computed over ALL offers, not the filtered page, so the
  // badge means the same under any active filter. Ranking by (discount desc, id)
  // with a hard rn<=K cap bounds it to at most K per category even when many
  // offers share the same discount value.
  const BEST_DEALS_PER_CATEGORY = 3;
  const tf =
    filters.timeframe === "upcoming"
      ? Prisma.sql`o."validFrom" > ${now}`
      : Prisma.sql`o."validFrom" <= ${now} AND o."validUntil" >= ${now}`;
  // "Cheaper soon" (src/lib/cheaper-later.ts) is for this week's feed only: a
  // next-week card is already the later offer. The price-history line
  // (src/lib/history-note.ts) too: it speaks about a deal running now.
  const thisWeek = filters.timeframe !== "upcoming";
  const [topRows, later, history, observed] = await Promise.all([
    db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT id FROM (
      SELECT o."id" AS id,
        ROW_NUMBER() OVER (
          PARTITION BY p."category" ORDER BY o."discountPercent" DESC, o."id"
        ) AS rn
      FROM "Offer" o
      JOIN "Product" p ON p."id" = o."productId"
      WHERE ${tf} AND o."discountPercent" IS NOT NULL
    ) ranked
    WHERE ranked.rn <= ${BEST_DEALS_PER_CATEGORY}
  `),
    thisWeek
      ? laterOffersByProduct(offers.map((o) => o.productId), now)
      : Promise.resolve(new Map<string, LaterOffer[]>()),
    thisWeek ? historyByProductStore(offers, now) : Promise.resolve(new Map<string, HistoryPoint[]>()),
    thisWeek ? observedWeeksByStore(now) : Promise.resolve(new Map<string, Set<string>>()),
  ]);
  const bestDealIds = new Set(topRows.map((r) => r.id));
  const noWeeks = new Set<string>();

  const items = offers.map(({ product: { description, ...product }, ...o }) => {
    const itemPrice = o.itemPrice == null ? null : Number(o.itemPrice);
    const deal = {
      dealKind: o.dealKind,
      dealMinQuantity: o.dealMinQuantity,
      itemPrice,
      supermarketSlug: o.supermarket.slug,
      product: {
        ...product,
        contentAmount: product.contentAmount == null ? null : String(product.contentAmount),
      },
    };
    // Several pack sizes at one price ("Pak 16 of 36 stuks"): a range instead of
    // one guessed per-unit price. Read from the size text, so offers stored
    // before the scraper stopped writing that guess show it right away too.
    const sizes = packSizes(
      description,
      product.contentAmount == null ? null : Number(product.contentAmount),
      product.contentUnit,
    );
    const range = unitPriceRange(itemPrice, sizes);
    return {
      ...o,
      product,
      pricePerUnit: sizes.kind === "one" ? o.pricePerUnit : null,
      // The scraper leaves pricePerUnitOf empty for these, so the unit comes from the product.
      unitPriceRange: range && product.contentUnit ? { ...range, of: product.contentUnit } : null,
      isBestDeal: bestDealIds.has(o.id),
      cheaperLater: cheaperLater(deal, later.get(o.productId) ?? []),
      historyNote: thisWeek
        ? historyNote(
            { ...deal, validFrom: o.validFrom },
            history.get(pairKey(o.productId, o.supermarketId)) ?? [],
            observed.get(o.supermarketId) ?? noWeeks,
            now,
          )
        : null,
    };
  });

  return {
    items,
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: Math.ceil(total / filters.pageSize),
  };
}

export type OffersResult = Awaited<ReturnType<typeof getOffers>>;

const pairKey = (productId: string, supermarketId: string) => `${productId}::${supermarketId}`;

/**
 * The sale-price points (PriceHistory, isOffer) of the offers that could get a
 * history line (one item, a pack size; history-note.ts checks the rest), by
 * product and store, from LOOKBACK_DAYS back. Uses the (productId, recordedAt) index.
 */
async function historyByProductStore(
  offers: Pick<OfferRow, "productId" | "dealMinQuantity" | "product">[],
  now: Date,
): Promise<Map<string, HistoryPoint[]>> {
  const byPair = new Map<string, HistoryPoint[]>();
  const ids = [
    ...new Set(
      offers.filter((o) => o.dealMinQuantity === 1 && o.product.contentAmount != null).map((o) => o.productId),
    ),
  ];
  if (ids.length === 0) return byPair;
  const rows = await db.priceHistory.findMany({
    where: {
      productId: { in: ids },
      isOffer: true,
      recordedAt: { gte: new Date(now.getTime() - LOOKBACK_DAYS * 864e5) },
    },
    select: {
      productId: true,
      supermarketId: true,
      price: true,
      dealKind: true,
      dealMinQuantity: true,
      itemPrice: true,
      recordedAt: true,
    },
  });
  for (const r of rows) {
    const key = pairKey(r.productId, r.supermarketId);
    const list = byPair.get(key) ?? [];
    list.push({
      price: Number(r.price),
      dealKind: r.dealKind,
      dealMinQuantity: r.dealMinQuantity,
      itemPrice: r.itemPrice == null ? null : Number(r.itemPrice),
      recordedAt: r.recordedAt,
    });
    byPair.set(key, list);
  }
  return byPair;
}

/**
 * The ISO weeks (isoWeekKey, Dutch time) in which each store has any sale-price
 * point, by supermarket id: a week without one was not scraped (history-note.ts).
 * The same for every feed page and only changed by a scrape, so cached for ten
 * minutes on its own key.
 */
function observedWeeksByStore(now: Date): Promise<Map<string, Set<string>>> {
  return cached("history-observed-weeks", 600_000, async () => {
    const since = new Date(now.getTime() - LOOKBACK_DAYS * 864e5);
    const rows = await db.$queryRaw<Array<{ supermarketId: string; at: Date }>>(Prisma.sql`
      SELECT "supermarketId", min("recordedAt") AS at
      FROM "PriceHistory"
      WHERE "isOffer" AND "recordedAt" >= ${since}
      GROUP BY "supermarketId", date_trunc('week', "recordedAt" AT TIME ZONE 'Europe/Amsterdam')
    `);
    const byStore = new Map<string, Set<string>>();
    for (const r of rows) {
      const weeks = byStore.get(r.supermarketId) ?? new Set<string>();
      weeks.add(isoWeekKey(r.at));
      byStore.set(r.supermarketId, weeks);
    }
    return byStore;
  });
}

/** The offers of these products that have not started yet, by product id. */
async function laterOffersByProduct(productIds: string[], now: Date): Promise<Map<string, LaterOffer[]>> {
  const byProduct = new Map<string, LaterOffer[]>();
  if (productIds.length === 0) return byProduct;
  const rows = await db.offer.findMany({
    where: { productId: { in: [...new Set(productIds)] }, validFrom: { gt: now } },
    select: {
      productId: true,
      dealKind: true,
      dealMinQuantity: true,
      itemPrice: true,
      validFrom: true,
      supermarket: { select: { slug: true, name: true } },
    },
  });
  for (const r of rows) {
    const list = byProduct.get(r.productId) ?? [];
    list.push({
      dealKind: r.dealKind,
      dealMinQuantity: r.dealMinQuantity,
      itemPrice: r.itemPrice == null ? null : Number(r.itemPrice),
      validFrom: r.validFrom,
      supermarket: r.supermarket,
    });
    byProduct.set(r.productId, list);
  }
  return byProduct;
}
