import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { CATEGORY_PAGES, STORE_PAGES, categoryPath, storeCategoryPath, storeNextWeekPath, storePath, storeSells } from "@/lib/seo";
import { MIN_COMBO_OFFERS } from "@/lib/landing-copy";
import { getBrowseCounts, getLastChanges } from "@/lib/queries/landing";
import { PRIVACY_UPDATED } from "@/lib/config";
import { feedPageCount } from "@/lib/offers-query";

// Served at /sitemap.xml (App Router file convention). Only the public,
// indexable routes belong here: the offers feed, the /aanbiedingen hub, one
// page per supermarket (/albert-heijn) and per category (/alcohol), the
// store+category pages (/albert-heijn/alcohol) with at least MIN_COMBO_OFFERS
// offers this week (thinner ones are noindex), and the privacy page.
// /basket and /favorites are per-user (auth-gated) and the sign-in/up routes
// carry no content, so they're intentionally left out (and blocked in robots).
// No changefreq or priority: Google ignores both. lastmod is when the offers on
// that page last changed (getLastChanges), so it only moves when there is
// something new to crawl; a page without that date has no lastmod. Every page
// of a store/category page is listed: /albert-heijn, /albert-heijn?pagina=2, …
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const page = (path: string, lastModified?: Date): MetadataRoute.Sitemap[number] => ({
    url: `${SITE_URL}${path}`,
    ...(lastModified && { lastModified }),
  });
  // Without the database the sitemap still lists the fixed pages.
  const [counts, changed] = await Promise.all([
    getBrowseCounts().catch(() => null),
    getLastChanges().catch(() => null),
  ]);
  const all = changed?.all ?? undefined;
  // The page and its ?pagina=2… pages (when the offer count is known).
  const pages = (path: string, total: number | undefined, lastModified?: Date) =>
    Array.from({ length: total ? feedPageCount(total) : 1 }, (_, i) =>
      page(i === 0 ? path : `${path}?pagina=${i + 1}`, lastModified),
    );
  const combos = counts
    ? STORE_PAGES.flatMap((s) =>
        CATEGORY_PAGES.flatMap((c) => {
          const key = `${s.dbSlug}|${c.category}`;
          const total = counts.byStoreCategory.get(key) ?? 0;
          return storeSells(s, c.category) && total >= MIN_COMBO_OFFERS ? pages(storeCategoryPath(s, c), total, changed?.byStoreCategory.get(key)) : [];
        }),
      )
    : [];
  return [
    page("", all),
    page("/aanbiedingen", all),
    ...STORE_PAGES.flatMap((s) => pages(storePath(s), counts?.byStore.get(s.dbSlug), changed?.byStore.get(s.dbSlug))),
    ...CATEGORY_PAGES.flatMap((c) =>
      pages(categoryPath(c), counts?.byCategory.get(c.category), changed?.byCategory.get(c.category)),
    ),
    ...combos,
    // Next week per store: also listed before the new folder is out (the page
    // then says when it is expected). No lastmod: not tracked for next week.
    ...STORE_PAGES.map((s) => page(storeNextWeekPath(s))),
    page("/privacy", new Date(`${PRIVACY_UPDATED}T00:00:00Z`)),
  ];
}
