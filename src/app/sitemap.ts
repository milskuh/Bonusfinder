import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { CATEGORY_PAGES, STORE_PAGES, categoryPath, storeCategoryPath, storePath } from "@/lib/seo";
import { MIN_COMBO_OFFERS } from "@/lib/landing-copy";
import { getBrowseCounts } from "@/lib/queries/landing";

// Served at /sitemap.xml (App Router file convention). Only the public,
// indexable routes belong here: the offers feed, the /aanbiedingen hub, one
// page per supermarket (/albert-heijn) and per category (/alcohol), the
// store+category pages (/albert-heijn/alcohol) with at least MIN_COMBO_OFFERS
// offers this week (thinner ones are noindex), and the privacy page.
// /basket and /favorites are per-user (auth-gated) and the sign-in/up routes
// carry no content, so they're intentionally left out (and blocked in robots).
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const page = (path: string, priority: number): MetadataRoute.Sitemap[number] => ({
    url: `${SITE_URL}${path}`,
    lastModified: now,
    changeFrequency: "daily",
    priority,
  });
  // Without the counts (database down) the sitemap still lists the fixed pages.
  const counts = await getBrowseCounts().catch(() => null);
  const combos = counts
    ? STORE_PAGES.flatMap((s) =>
        CATEGORY_PAGES.filter(
          (c) => (counts.byStoreCategory.get(`${s.dbSlug}|${c.category}`) ?? 0) >= MIN_COMBO_OFFERS,
        ).map((c) => page(storeCategoryPath(s, c), 0.6)),
      )
    : [];
  return [
    page("", 1),
    page("/aanbiedingen", 0.8),
    ...STORE_PAGES.map((s) => page(storePath(s), 0.9)),
    ...CATEGORY_PAGES.map((c) => page(categoryPath(c), 0.7)),
    ...combos,
    { ...page("/privacy", 0.2), changeFrequency: "yearly" },
  ];
}
