import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { CATEGORY_PAGES, STORE_PAGES, categoryPath, storeCategoryPath, storePath } from "@/lib/seo";
import { MIN_COMBO_OFFERS } from "@/lib/landing-copy";
import { getBrowseCounts, getLastChanges } from "@/lib/queries/landing";
import { PRIVACY_UPDATED } from "@/lib/config";

// Served at /sitemap.xml (App Router file convention). Only the public,
// indexable routes belong here: the offers feed, the /aanbiedingen hub, one
// page per supermarket (/albert-heijn) and per category (/alcohol), the
// store+category pages (/albert-heijn/alcohol) with at least MIN_COMBO_OFFERS
// offers this week (thinner ones are noindex), and the privacy page.
// /basket and /favorites are per-user (auth-gated) and the sign-in/up routes
// carry no content, so they're intentionally left out (and blocked in robots).
// No changefreq or priority: Google ignores both. lastmod is when the offers on
// that page last changed (getLastChanges), so it only moves when there is
// something new to crawl; a page without that date has no lastmod.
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
  const combos = counts
    ? STORE_PAGES.flatMap((s) =>
        CATEGORY_PAGES.filter(
          (c) => (counts.byStoreCategory.get(`${s.dbSlug}|${c.category}`) ?? 0) >= MIN_COMBO_OFFERS,
        ).map((c) => page(storeCategoryPath(s, c), changed?.byStoreCategory.get(`${s.dbSlug}|${c.category}`))),
      )
    : [];
  return [
    page("", all),
    page("/aanbiedingen", all),
    ...STORE_PAGES.map((s) => page(storePath(s), changed?.byStore.get(s.dbSlug))),
    ...CATEGORY_PAGES.map((c) => page(categoryPath(c), changed?.byCategory.get(c.category))),
    ...combos,
    page("/privacy", new Date(`${PRIVACY_UPDATED}T00:00:00Z`)),
  ];
}
