import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { CATEGORY_PAGES, STORE_PAGES, categoryPath, storeCategoryPath, storeNextWeekPath, storePath } from "@/lib/seo";
import { getIndexability, type IndexRoute } from "@/lib/indexability";
import { getBrowseCounts, getLastChanges } from "@/lib/queries/landing";
import { PRIVACY_UPDATED } from "@/lib/config";
import { feedPageCount } from "@/lib/offers-query";

// Served at /sitemap.xml (App Router file convention). Only pages that
// getIndexability (src/lib/indexability.ts) calls "index" belong here: the
// offers feed, the /aanbiedingen hub, one page per supermarket (/albert-heijn)
// and per category (/alcohol), the allowlisted store+category pages
// (/albert-heijn/alcohol), next week per store and the privacy page. The same
// function sets the pages' robots tag, so the sitemap never lists a noindex page.
// /basket, /favorites and the sign-in/up routes are noindex and left out.
// No changefreq or priority: Google ignores both. lastmod is when the offers on
// that page last changed (getLastChanges), so it only moves when there is
// something new to crawl; a page without that date has no lastmod. Every page
// of a store/category page is listed: /albert-heijn, /albert-heijn?pagina=2, …
export const revalidate = 3600;

const indexable = (route: IndexRoute) => getIndexability(route) === "index";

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
  const combos = STORE_PAGES.flatMap((s) =>
    CATEGORY_PAGES.filter((c) => indexable({ kind: "landing", store: s, category: c })).flatMap((c) => {
      const key = `${s.dbSlug}|${c.category}`;
      return pages(storeCategoryPath(s, c), counts?.byStoreCategory.get(key), changed?.byStoreCategory.get(key));
    }),
  );
  return [
    ...(indexable({ kind: "home" }) ? [page("", all)] : []),
    ...(indexable({ kind: "hub" }) ? [page("/aanbiedingen", all)] : []),
    ...STORE_PAGES.filter((s) => indexable({ kind: "landing", store: s })).flatMap((s) =>
      pages(storePath(s), counts?.byStore.get(s.dbSlug), changed?.byStore.get(s.dbSlug)),
    ),
    ...CATEGORY_PAGES.filter((c) => indexable({ kind: "landing", category: c })).flatMap((c) =>
      pages(categoryPath(c), counts?.byCategory.get(c.category), changed?.byCategory.get(c.category)),
    ),
    ...combos,
    // Next week per store: also listed before the new folder is out (the page
    // then says when it is expected). No lastmod: not tracked for next week.
    ...STORE_PAGES.filter((s) => indexable({ kind: "nextWeek", store: s })).map((s) => page(storeNextWeekPath(s))),
    ...(indexable({ kind: "privacy" }) ? [page("/privacy", new Date(`${PRIVACY_UPDATED}T00:00:00Z`))] : []),
  ];
}
