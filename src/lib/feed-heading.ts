// src/lib/feed-heading.ts
// The feed's H1 and subtitle for a store and/or category filter, in NL and EN.
// Shared by the feed (which updates its heading as filters change) and by the
// pages' metadata, so the <title> and the visible H1 always say the same thing.
// Pure and DB-free.
import type { Category } from "@prisma/client";
import type { Locale } from "@/lib/i18n";
import type { Timeframe } from "@/lib/validation/filters";
import { categoryLabel } from "@/lib/categories";
import { CATEGORY_PAGES, dealsPhrase, nounTitle, storeByDbSlug } from "@/lib/seo";

export interface FeedHeading {
  title: string;
  subtitle: string;
}

/**
 * Heading for a filter with at most one store and one category that both have
 * a page. Null for anything else (no filter, several stores/categories): the
 * feed then shows its generic heading.
 */
export function feedHeading(
  supermarkets: readonly string[],
  categories: readonly string[],
  locale: Locale,
  timeframe: Timeframe = "current",
): FeedHeading | null {
  if (supermarkets.length > 1 || categories.length > 1) return null;
  if (supermarkets.length === 0 && categories.length === 0) return null;
  const store = supermarkets[0] ? storeByDbSlug(supermarkets[0]) : undefined;
  const page = categories[0] ? CATEGORY_PAGES.find((p) => p.category === categories[0]) : undefined;
  if ((supermarkets[0] && !store) || (categories[0] && !page)) return null;

  const cat = page ? categoryLabel(page.category as Category, locale) : null;
  const upcoming = timeframe === "upcoming";

  if (locale === "en") {
    const week = upcoming ? "next week" : "this week";
    if (store && cat) {
      return {
        title: `${cat} deals at ${store.name} ${week}`,
        subtitle: `Every ${store.name} deal in ${cat.toLowerCase()}, in one place.`,
      };
    }
    if (store) {
      return { title: `${store.name} deals ${week}`, subtitle: `Every ${store.name} deal in one place.` };
    }
    return {
      title: `${cat} deals ${week}`,
      subtitle: `${cat} on offer at every supermarket, in one place.`,
    };
  }

  const week = upcoming ? "volgende week" : "deze week";
  if (store && page) {
    return {
      title: `${dealsPhrase(page)} bij ${store.name} ${week}`,
      subtitle: `${nounTitle(page)} in de aanbieding bij ${store.name}, op één plek.`,
    };
  }
  if (store) {
    return {
      title: `${store.name} ${store.dealWord} ${week}`,
      subtitle: `Alle aanbiedingen van ${store.name} op één plek.`,
    };
  }
  return {
    title: `${dealsPhrase(page!)} ${week}`,
    subtitle: `${nounTitle(page!)} in de aanbieding bij alle supermarkten, op één plek.`,
  };
}
