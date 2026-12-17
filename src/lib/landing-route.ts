// src/lib/landing-route.ts
// What the store/category routes share: which page a URL is, and its metadata.
// /albert-heijn, /groente and /albert-heijn/groente, and their pages
// ?pagina=2 and further (next.config.ts rewrites those to
// /<slug>/pagina/<n> and /<slug>/<categorie>/pagina/<n>, so each page is
// ISR-cached on its own).
import type { Metadata } from "next";
import { getLandingData } from "@/lib/queries/landing";
import { categoryByUrlSlug, openGraphFor, storeByUrlSlug, storeSells } from "@/lib/seo";
import { feedPageCount } from "@/lib/offers-query";
import { robotsFor } from "@/lib/indexability";
import {
  landingDescription,
  landingMetaTitle,
  scopePagePath,
  scopePath,
  type LandingScope,
} from "@/lib/landing-copy";

/** /albert-heijn (a store) or /groente (a category); store and category slugs never overlap. */
export function scopeForSlug(slug: string): LandingScope | null {
  const store = storeByUrlSlug(slug);
  if (store) return { store };
  const category = categoryByUrlSlug(slug);
  return category ? { category } : null;
}

/**
 * /albert-heijn/groente. Null (the page is a 404) for unknown slugs and for a
 * category the store doesn't sell (/gall-en-gall/huisdier), whatever this
 * week's offers are.
 */
export function scopeForCombo(slug: string, categorie: string): LandingScope | null {
  const store = storeByUrlSlug(slug);
  const category = categoryByUrlSlug(categorie);
  if (!store || !category) return null;
  return storeSells(store, category.category) ? { store, category } : null;
}

/** The page number in /<slug>/pagina/<n>: a whole number from 1, else null. */
export function parsePageNumber(n: string): number | null {
  return /^[1-9]\d{0,3}$/.test(n) ? Number(n) : null;
}

/** Title, description, canonical, robots and Open Graph of page `page` of a store/category page. */
export async function landingMetadata(scope: LandingScope, page = 1): Promise<Metadata> {
  const data = await getLandingData({ supermarket: scope.store?.dbSlug, category: scope.category?.category });
  if (page > feedPageCount(data.total)) return {};
  const title = landingMetaTitle(scope, page);
  const description = landingDescription(scope, data, page);
  const path = scopePagePath(scope, page);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    // The same count as the list on the page and its "Alle N" heading (SEO-01).
    robots: robotsFor({ kind: "landing", ...scope, page, offers: data.total }),
    openGraph: openGraphFor({ title, description, path, imagePath: `${scopePath(scope)}/opengraph-image` }),
  };
}
