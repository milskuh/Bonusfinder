import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import { CATEGORY_PAGES, STORE_PAGES, categoryPath, storePath } from "@/lib/seo";

// Served at /sitemap.xml (App Router file convention). Only the public,
// indexable routes belong here: the offers feed, the /aanbiedingen hub, one
// landing page per supermarket and per category, and the privacy page.
// /basket and /favorites are per-user (auth-gated) and the sign-in/up routes
// carry no content, so they're intentionally left out (and blocked in robots).
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const page = (path: string, priority: number): MetadataRoute.Sitemap[number] => ({
    url: `${SITE_URL}${path}`,
    lastModified: now,
    changeFrequency: "daily",
    priority,
  });
  return [
    page("", 1),
    page("/aanbiedingen", 0.8),
    ...STORE_PAGES.map((s) => page(storePath(s), 0.9)),
    ...CATEGORY_PAGES.map((c) => page(categoryPath(c), 0.7)),
    { ...page("/privacy", 0.2), changeFrequency: "yearly" },
  ];
}
