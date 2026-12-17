// src/lib/indexability.ts
// The one place that decides whether a page may be indexed (GSC indexing task
// I2). The page's robots tag, the sitemap and the links below the feed all ask
// getIndexability, so they can't disagree. Pure and DB-free: a store/category
// page gets its count of current offers from the caller, which takes it from
// the same filter the feed uses (validFrom <= now <= validUntil). Since
// 17 December 2026 (SEO-01) a page with no offers is noindex and out of the
// sitemap; otherwise the rule doesn't read offers, so a page with offers
// doesn't move in and out of the index from week to week.
//
//   home, /aanbiedingen, /privacy, volgende week                      index
//   (/volgende-week and /<winkel>/volgende-week)
//   store or category page with no current offers                    noindex, follow
//   store or category page with at least one                         index
//   store × category the store doesn't sell (StorePage.categories)   notFound
//   store × category with no current offers                          noindex, follow
//   store × category on the allowlist (indexable-combos.ts)           index
//   store × category the store sells, not on the allowlist           noindex, follow
//   ?pagina=N                                                         as page 1
//   /sign-in, /sign-up, /favorites, /basket                           noindex, follow
//   /bespaargids and its published posts                              index
//   /bespaargids while it has no published post                      noindex, follow
//   a draft post (exists in `next dev` only)                         noindex, follow
//   /bespaargids/auteur/<slug> with a published post                  index
//   /bespaargids/auteur/<slug> without one                            noindex, follow
import type { Metadata } from "next";
import { INDEXABLE_COMBOS } from "@/lib/indexable-combos";
import { storeSells, type CategoryPage, type StorePage } from "@/lib/seo";

export type Indexability = "index" | "noindex" | "notFound";

export type IndexRoute =
  | { kind: "home" | "hub" | "privacy" | "account" }
  /** /bespaargids; `empty` while it has no published post. */
  | { kind: "guides"; empty: boolean }
  /** /bespaargids/<slug>. */
  | { kind: "guide"; draft: boolean }
  /** /bespaargids/auteur/<slug>; `posts` counts their published posts. */
  | { kind: "author"; posts: number }
  /** /albert-heijn/volgende-week; without a store: /volgende-week. */
  | { kind: "nextWeek"; store?: StorePage }
  /**
   * /albert-heijn, /groente, /albert-heijn/groente; `page` 2+ is ?pagina=N.
   * `offers`: how many current offers the page lists (all its pages together).
   */
  | { kind: "landing"; store?: StorePage; category?: CategoryPage; page?: number; offers: number };

export function getIndexability(route: IndexRoute): Indexability {
  switch (route.kind) {
    case "account":
      return "noindex";
    case "guides":
      return route.empty ? "noindex" : "index";
    case "guide":
      return route.draft ? "noindex" : "index";
    case "author":
      return route.posts > 0 ? "index" : "noindex";
    case "landing": {
      const { store, category, offers } = route;
      if (store && category && !storeSells(store, category.category)) return "notFound";
      // No offers this week: the page still answers (200, and says so) but
      // stays out of the index and the sitemap (SEO-01).
      if (offers === 0) return "noindex";
      if (store && category) {
        return INDEXABLE_COMBOS.has(`${store.urlSlug}/${category.urlSlug}`) ? "index" : "noindex";
      }
      return "index";
    }
    default:
      return "index";
  }
}

/** The robots metadata for a page: nothing for an indexable page, else noindex, follow. */
export function robotsFor(route: IndexRoute): Metadata["robots"] {
  return getIndexability(route) === "index" ? undefined : { index: false, follow: true };
}

/**
 * Metadata for the per-user and auth pages (/favorites, /basket, /sign-in,
 * /sign-up): noindex, and an empty `alternates` so they don't inherit the root
 * layout's canonical to the homepage. Links on them may still be followed.
 */
export function accountPageMetadata(title: string): Metadata {
  return { title, robots: robotsFor({ kind: "account" }), alternates: {} };
}
