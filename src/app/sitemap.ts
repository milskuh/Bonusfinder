import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";
import {
  CATEGORY_PAGES,
  NEXT_WEEK_PATH,
  STORE_PAGES,
  categoryPath,
  storeCategoryPath,
  storeNextWeekPath,
  storePath,
} from "@/lib/seo";
import { getIndexability, type IndexRoute } from "@/lib/indexability";
import { getBrowseCounts, getLastChanges } from "@/lib/queries/landing";
import { PRIVACY_UPDATED } from "@/lib/config";
import { GUIDES, guidePath } from "@/lib/guides/config";
import { AUTHORS, authorPath } from "@/lib/guides/authors";
import { getGuides, lastChanged } from "@/lib/guides/content";

// Served at /sitemap.xml (App Router file convention). Only pages that
// getIndexability (src/lib/indexability.ts) calls "index" belong here: the
// offers feed, the /aanbiedingen hub, one page per supermarket (/albert-heijn)
// and per category (/alcohol) with offers this week, the allowlisted
// store+category pages with offers this week (/albert-heijn/alcohol), next
// week for all stores and per store, the privacy page and the Bespaargids
// (/bespaargids, its published posts and the pages of their authors). The same
// function sets the pages' robots tag, so the sitemap never lists a noindex page.
// /basket, /favorites and the sign-in/up routes are noindex and left out; robots.ts
// lets Google crawl them, so it can see that noindex.
// No changefreq or priority: Google ignores both. lastmod is when the offers on
// that page last changed (getLastChanges), so it only moves when there is
// something new to crawl; a page without that date has no lastmod. Only page 1
// of a store/category page is listed (GSC indexing task I3): /albert-heijn?pagina=2
// is a moving slice of the same offers. Those pages stay indexable and
// self-canonical, and page 1 links to them with plain <a href> links.
export const revalidate = 3600;

const indexable = (route: IndexRoute) => getIndexability(route) === "index";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const page = (path: string, lastModified?: Date): MetadataRoute.Sitemap[number] => ({
    url: `${SITE_URL}${path}`,
    ...(lastModified && { lastModified }),
  });
  // Current offers per store, category and store × category: the same filter
  // as the feed and the pages' own robots tag (SEO-01). A database error at
  // runtime throws, so the last good sitemap stays up; during `next build` the
  // counts are empty and the store and category pages wait for the next
  // revalidation.
  const counts = await getBrowseCounts();
  // Without lastmod dates the sitemap still lists the pages.
  const changed = await getLastChanges().catch(() => null);
  const all = changed?.all ?? undefined;
  const guides = getGuides({ includeDrafts: false });
  const combos = STORE_PAGES.flatMap((s) =>
    CATEGORY_PAGES.filter((c) =>
      indexable({ kind: "landing", store: s, category: c, offers: counts.byStoreCategory.get(`${s.dbSlug}|${c.category}`) ?? 0 }),
    ).map((c) =>
      page(storeCategoryPath(s, c), changed?.byStoreCategory.get(`${s.dbSlug}|${c.category}`)),
    ),
  );
  return [
    ...(indexable({ kind: "home" }) ? [page("", all)] : []),
    ...(indexable({ kind: "hub" }) ? [page("/aanbiedingen", all)] : []),
    ...STORE_PAGES.filter((s) => indexable({ kind: "landing", store: s, offers: counts.byStore.get(s.dbSlug) ?? 0 })).map((s) =>
      page(storePath(s), changed?.byStore.get(s.dbSlug)),
    ),
    ...CATEGORY_PAGES.filter((c) => indexable({ kind: "landing", category: c, offers: counts.byCategory.get(c.category) ?? 0 })).map((c) =>
      page(categoryPath(c), changed?.byCategory.get(c.category)),
    ),
    ...combos,
    // Next week, all stores and per store: also listed before the new folders
    // are out (the pages then say when they are expected). No lastmod: not
    // tracked for next week.
    ...(indexable({ kind: "nextWeek" }) ? [page(NEXT_WEEK_PATH)] : []),
    ...STORE_PAGES.filter((s) => indexable({ kind: "nextWeek", store: s })).map((s) => page(storeNextWeekPath(s))),
    ...(indexable({ kind: "privacy" }) ? [page("/privacy", new Date(`${PRIVACY_UPDATED}T00:00:00Z`))] : []),
    // The Bespaargids: the overview (lastmod: the newest change to any post)
    // and every published post (lastmod: its `updated`, else its `date`).
    ...(indexable({ kind: "guides", empty: guides.length === 0 })
      ? [page(GUIDES.path, day(guides.map(lastChanged).sort().at(-1)!))]
      : []),
    ...guides
      .filter((g) => indexable({ kind: "guide", draft: g.draft }))
      .map((g) => page(guidePath(g.slug), day(lastChanged(g)))),
    // An author page once it has a published post (lastmod: their newest change).
    ...AUTHORS.flatMap((a) => {
      const theirs = guides.filter((g) => g.author.slug === a.slug);
      return indexable({ kind: "author", posts: theirs.length })
        ? [page(authorPath(a.slug), day(theirs.map(lastChanged).sort().at(-1)!))]
        : [];
    }),
  ];
}

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
