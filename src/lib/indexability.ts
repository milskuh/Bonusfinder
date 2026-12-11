// src/lib/indexability.ts
// The one place that decides whether a page may be indexed (GSC indexing task
// I2). The page's robots tag, the sitemap and the links below the feed all ask
// getIndexability, so they can't disagree. Pure and DB-free: nothing here
// depends on this week's offers, so a page doesn't move in and out of the index
// from week to week.
//
//   home, /aanbiedingen, /privacy, stores, categories, volgende week  index
//   (/volgende-week and /<winkel>/volgende-week)
//   store × category on the allowlist (indexable-combos.ts)           index
//   store × category the store sells, not on the allowlist           noindex, follow
//   store × category the store doesn't sell (StorePage.categories)   notFound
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
  /** /albert-heijn, /groente, /albert-heijn/groente; `page` 2+ is ?pagina=N. */
  | { kind: "landing"; store?: StorePage; category?: CategoryPage; page?: number };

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
      const { store, category } = route;
      if (store && category) {
        if (!storeSells(store, category.category)) return "notFound";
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
