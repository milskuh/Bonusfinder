// src/lib/validation/filters.ts
// Eén bron van waarheid voor query-parameters. De afgeleide types (OfferFilters,
// SearchParams, ...) worden zowel server-side (route handlers/queries) als
// client-side (React Query hooks) geïmporteerd → end-to-end type-safe.
import { z } from "zod";
import { Category } from "@prisma/client";

export const offerSortSchema = z
  .enum(["newest", "discount", "price", "unitPrice"])
  .default("newest");
export type OfferSort = z.infer<typeof offerSortSchema>;

// Which validity window the feed shows: the currently-running week (default) or
// next week's ad, once a source has published it. See timeframeWhere in
// lib/queries/timeframe.ts for the exact date predicate each maps to.
export const timeframeSchema = z.enum(["current", "upcoming"]).default("current");
export type Timeframe = z.infer<typeof timeframeSchema>;

export const offerFiltersSchema = z.object({
  // Vrije-tekst zoekopdracht over productnamen (Postgres full-text search).
  // Leeg/afwezig => geen filtering (zie getOffers). Getrimd + gemaximeerd.
  q: z.string().trim().max(100).optional(),
  supermarkets: z.array(z.string()).optional(), // slugs: ["ah", "jumbo"]
  categories: z.array(z.nativeEnum(Category)).optional(),
  subcategories: z.array(z.string()).optional(),
  brands: z.array(z.string()).optional(),
  priceMin: z.coerce.number().nonnegative().optional(),
  priceMax: z.coerce.number().nonnegative().optional(),
  discountMin: z.coerce.number().min(0).max(100).optional(),
  expiringToday: z.boolean().optional(),
  timeframe: timeframeSchema,
  sort: offerSortSchema,
  // `page` is capped (not just positive) so a crafted deep offset can't force a
  // slow full-table scan as the catalogue grows — 10 000 × max pageSize 60 is far
  // beyond any real page count. Over the cap → 400, same as an out-of-range pageSize.
  page: z.coerce.number().int().positive().max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
});
export type OfferFilters = z.infer<typeof offerFiltersSchema>;

/** Parse filters uit URLSearchParams (multi-waarden komma-gescheiden). */
export function parseOfferFilters(sp: URLSearchParams): OfferFilters {
  const list = (key: string) => {
    const v = sp.get(key);
    return v ? v.split(",").filter(Boolean) : undefined;
  };
  return offerFiltersSchema.parse({
    q: sp.get("q") ?? undefined,
    supermarkets: list("supermarkets"),
    categories: list("categories"),
    subcategories: list("subcategories"),
    brands: list("brands"),
    priceMin: sp.get("priceMin") ?? undefined,
    priceMax: sp.get("priceMax") ?? undefined,
    discountMin: sp.get("discountMin") ?? undefined,
    expiringToday: sp.get("expiringToday") === "true" || undefined,
    timeframe: sp.get("timeframe") ?? undefined,
    sort: sp.get("sort") ?? undefined,
    page: sp.get("page") ?? undefined,
    pageSize: sp.get("pageSize") ?? undefined,
  });
}

export const searchSchema = z.object({
  q: z.string().min(2).max(100),
  page: z.coerce.number().int().positive().max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
});
export type SearchParams = z.infer<typeof searchSchema>;

export const favoriteBodySchema = z.object({ productId: z.string().cuid() });
export type FavoriteBody = z.infer<typeof favoriteBodySchema>;

/**
 * A device's favorites, for POST /api/products/lookup (signed out) and POST
 * /api/favorites/merge (on sign-in). At most MAX_LOCAL_FAVORITES, as the
 * browser keeps (src/lib/local-favorites.ts).
 */
export const productIdsBodySchema = z.object({ ids: z.array(z.string().cuid()).max(200) });
export type ProductIdsBody = z.infer<typeof productIdsBodySchema>;
