"use client";

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { toSearchParams, type OffersQuery } from "@/lib/offers-query";
import type { CheaperLater } from "@/lib/cheaper-later";
import type { HistoryNote } from "@/lib/history-note";

export type { OffersQuery };

// Shape of a single offer as serialized by GET /api/offers. Note: Prisma
// Decimal fields (salePrice, pricePerUnit, ...) arrive as strings over JSON.
export type OfferListItem = {
  id: string;
  productId: string;
  supermarketId: string;
  salePrice: string | null;
  originalPrice: string | null;
  /**
   * A deal on a group of products at different prices (AH "1 euro korting" on
   * six kinds of chicken): salePrice / originalPrice are the lowest, these the
   * highest. Null (or absent) for one price.
   */
  salePriceMax?: string | null;
  originalPriceMax?: string | null;
  discountPercent: number | null;
  offerText: string | null;
  pricePerUnit: string | null;
  pricePerUnitOf: string | null;
  /**
   * Cheapest and dearest price per `of` (kg, l, stuk) when one price covers
   * several pack sizes ("Pak 16 of 36 stuks"); pricePerUnit is null then. See
   * src/lib/pack-sizes.ts.
   */
  unitPriceRange?: { low: number; high: number; of: string } | null;
  validFrom: string;
  validUntil: string;
  createdAt: string;
  isBestDeal: boolean;
  /** A cheaper offer of the same product that starts later; see src/lib/cheaper-later.ts. */
  cheaperLater?: CheaperLater | null;
  /** What this store's price history says about the deal; see src/lib/history-note.ts. */
  historyNote?: HistoryNote | null;
  /** This store's own page for the offer; see src/lib/offer-link.ts. */
  url?: string | null;
  /** This deal's own photo; null when none of the store's links worked (src/lib/offer-image.ts). */
  imageUrl?: string | null;
  /** The deal behind offerText (src/lib/deal.ts); null until the offer is scraped again. */
  dealKind?: string | null;
  /** Items to buy to get the deal: 2 for "2 voor 5,00" and "1+1 gratis". */
  dealMinQuantity?: number | null;
  /** One item's price when buying dealMinQuantity. */
  itemPrice?: string | null;
  supermarket: { slug: string; name: string; logoUrl: string | null };
  product: {
    id: string;
    name: string;
    nameEn: string | null;
    nameBrand?: string | null;
    brand: string | null;
    imageUrl: string | null;
    url: string | null;
    category: string;
    subcategory: string | null;
    contentAmount: string | null;
    contentUnit: string | null;
  };
};

export type OffersResponse = {
  items: OfferListItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};


async function fetchOffers(query: OffersQuery, page: number): Promise<OffersResponse> {
  const sp = toSearchParams(query);
  sp.set("page", String(page));
  const res = await fetch(`/api/offers?${sp.toString()}`);
  if (!res.ok) {
    throw new Error(`Kon aanbiedingen niet laden (${res.status})`);
  }
  return res.json();
}

export function useOffers(
  query: OffersQuery = {},
  options?: {
    enabled?: boolean;
    /**
     * A page rendered on the server for exactly this query. Seeds the cache so
     * the offers are in the HTML and don't refetch on load; scrolling continues
     * from the page after it (on /albert-heijn?pagina=3 that is page 4). Only
     * pass it while `query` is the one it was fetched for.
     */
    initialPage?: OffersResponse;
    /**
     * Keep showing the previous filter's offers while the new filter loads
     * (isPlaceholderData is true meanwhile) instead of dropping back to the
     * pending state, so the list doesn't collapse to skeletons and grow again
     * on every filter change.
     */
    keepPrevious?: boolean;
  },
) {
  const start = options?.initialPage?.page ?? 1;
  return useInfiniteQuery({
    // Key over all filters + sort (but NOT page): changing any filter yields a
    // new key, so the infinite query resets and refetches from page 1. A list
    // that starts at a later page (?pagina=N) is its own entry.
    queryKey: ["offers", toSearchParams(query).toString(), ...(start > 1 ? [start] : [])],
    queryFn: ({ pageParam }) => fetchOffers(query, pageParam),
    initialPageParam: start,
    // More pages remain while the last fetched page is below the total count.
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.pageCount ? lastPage.page + 1 : undefined,
    // Lets a caller (e.g. the hero, which runs two mutually-exclusive query
    // branches) keep the inactive branch from fetching. Defaults to on.
    enabled: options?.enabled ?? true,
    ...(options?.keepPrevious && { placeholderData: keepPreviousData }),
    ...(options?.initialPage && {
      initialData: { pages: [options.initialPage], pageParams: [start] },
    }),
  });
}
