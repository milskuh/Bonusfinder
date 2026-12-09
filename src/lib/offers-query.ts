// src/lib/offers-query.ts
// The offers feed's query as the browser sends it to /api/offers, shared by
// the client hooks and the server pages. A server page that renders a list
// ahead of the browser (the first feed page, the top-deals strip) builds the
// same query here and parses it like the API does, so its result can seed the
// browser's cache for exactly that query. Pure; no React.
import { HERO_DRINKS, HERO_FRESH } from "@/lib/categories";
import type { OfferSort, Timeframe } from "@/lib/validation/filters";
import type { OffersResponse } from "@/hooks/use-offers";

// Filters that drive the query. `page` is intentionally absent — it's the
// infinite-query pageParam, not a caller-supplied filter (see useOffers).
export type OffersQuery = {
  q?: string;
  sort?: OfferSort;
  timeframe?: Timeframe;
  pageSize?: number;
  supermarkets?: string[];
  categories?: string[];
  discountMin?: number;
};

/** Serialize just the filters (no page) — this doubles as the query cache key. */
export function toSearchParams(query: OffersQuery): URLSearchParams {
  const sp = new URLSearchParams();
  if (query.q) sp.set("q", query.q);
  if (query.sort) sp.set("sort", query.sort);
  // Only send when non-default so 'current' keeps clean URLs + the existing cache key.
  if (query.timeframe && query.timeframe !== "current") sp.set("timeframe", query.timeframe);
  if (query.pageSize) sp.set("pageSize", String(query.pageSize));
  if (query.supermarkets?.length) sp.set("supermarkets", query.supermarkets.join(","));
  if (query.categories?.length) sp.set("categories", query.categories.join(","));
  if (query.discountMin != null) sp.set("discountMin", String(query.discountMin));
  return sp;
}

/** Cards in the top-deals strip. */
export const HERO_MAX = 12;

// Category enum values are plain strings on the wire; the offers filter validates
// them against the same enum server-side.
const FRESH = HERO_FRESH as unknown as string[];
const DRINKS = HERO_DRINKS as unknown as string[];

/**
 * The top-deals strip's queries for a store/category filter. Without a
 * category filter it interleaves fresh (Vers) and drinks (Dranken) by
 * discount; with one it shows the biggest discounts within those categories.
 */
export function heroQueries(supermarkets: string[], categories: string[]) {
  return {
    fresh: { sort: "discount", timeframe: "current", categories: FRESH, supermarkets, discountMin: 10, pageSize: 10 },
    drinks: { sort: "discount", timeframe: "current", categories: DRINKS, supermarkets, discountMin: 10, pageSize: 10 },
    filtered: { sort: "discount", timeframe: "current", categories, supermarkets, discountMin: 5, pageSize: HERO_MAX },
  } satisfies Record<string, OffersQuery>;
}

/** The top-deals strip's first pages, fetched on the server for the page's own filter. */
export type HeroInitial = {
  fresh?: OffersResponse;
  drinks?: OffersResponse;
  filtered?: OffersResponse;
};
