// src/lib/landing-copy.ts
// Copy for the store/category feed pages, built from the page's data: the
// <title>/description (Dutch, the site's language for search), the FAQ in NL
// and EN (the visible FAQ follows the language toggle; the FAQPage structured
// data uses the Dutch one) and the link sections below the feed. Pure.
import type { Category } from "@prisma/client";
import type { LandingData } from "@/lib/queries/landing";
import { categoryLabel } from "@/lib/categories";
import { feedHeading } from "@/lib/feed-heading";
import {
  CATEGORY_PAGES,
  STORE_PAGES,
  categoryPath,
  dayLabel,
  euroLabel,
  listLabel,
  metaDescription,
  metaTitle,
  storeCategoryPath,
  storePath,
  type CategoryPage,
  type StorePage,
} from "@/lib/seo";

export interface LandingScope {
  store?: StorePage;
  category?: CategoryPage;
}

export type Faq = Array<{ q: string; a: string }>;

export const scopePath = ({ store, category }: LandingScope) =>
  store && category ? storeCategoryPath(store, category) : store ? storePath(store) : categoryPath(category!);

/** Combination pages with fewer offers than this are thin: noindex, not in the sitemap. */
export const MIN_COMBO_OFFERS = 3;

export function isIndexable(scope: LandingScope, total: number): boolean {
  return scope.store && scope.category ? total >= MIN_COMBO_OFFERS : total > 0;
}

export function landingTitle(scope: LandingScope): string {
  return feedHeading(
    scope.store ? [scope.store.dbSlug] : [],
    scope.category ? [scope.category.category] : [],
    "nl",
  )!.title;
}

/**
 * The <title>: the phrase people search ("AH bonus deze week", "Alcohol
 * aanbiedingen deze week") first, then the brand when it still fits in
 * TITLE_MAX. Use it as `title: { absolute }` so the layout doesn't add the brand twice.
 */
export function landingMetaTitle({ store, category }: LandingScope): string {
  if (store && category) {
    return metaTitle(
      `${category.label} aanbiedingen bij ${store.name} deze week`,
      `${category.label} bij ${store.name} deze week`,
      `${category.label} bij ${store.name}`,
    );
  }
  if (store) {
    return store.searchPhrase
      ? metaTitle(`${store.searchPhrase} deze week: alle ${store.name} aanbiedingen`, `${store.searchPhrase} deze week`)
      : metaTitle(`${store.name} aanbiedingen en folder deze week`, `${store.name} aanbiedingen deze week`);
  }
  const keyword = `${category!.label} aanbiedingen deze week`;
  return metaTitle(`${keyword} bij alle supermarkten`, keyword);
}

/** Meta description, at most DESCRIPTION_MAX characters, keyword first. */
export function landingDescription(scope: LandingScope, data: LandingData): string {
  const { store, category } = scope;
  const until = data.usualUntil ? `Geldig t/m ${dayLabel(data.usualUntil)}.` : "";
  const fresh = ["Drie keer per dag bijgewerkt.", "Elke dag bijgewerkt."];
  if (store && category) {
    const keyword = `${category.label} aanbiedingen bij ${store.name} deze week`;
    return data.total > 0
      ? metaDescription(`${keyword}: ${data.total} acties met prijzen en kortingen op een rij.`, until, fresh)
      : metaDescription(`${keyword} op Bonusfinder: prijzen, kortingen en acties.`, fresh);
  }
  if (store) {
    const keyword = `${store.searchPhrase ?? `${store.name} aanbiedingen`} deze week`;
    return data.total > 0
      ? metaDescription(`${keyword}: alle ${data.total} acties met prijzen, kortingen en 1+1 gratis op een rij.`, until, fresh)
      : metaDescription(`${keyword} op Bonusfinder: prijzen, kortingen en acties uit de folder.`, fresh[0]);
  }
  const keyword = `${category!.label} aanbiedingen deze week`;
  const names = data.byStore.map((s) => s.name);
  const storeList = names.length > 3 ? `${names.slice(0, 3).join(", ")} en meer` : listLabel(names);
  return data.total > 0
    ? metaDescription(`${keyword}: ${data.total} acties bij ${storeList}.`, [
        "Vergelijk prijzen en kortingen van alle supermarkten op één plek.",
        "Vergelijk alle supermarkten op één plek.",
      ])
    : metaDescription(`${keyword} bij alle supermarkten op één plek.`, "Drie keer per dag bijgewerkt op Bonusfinder.");
}

export function landingCrumbs({ store, category }: LandingScope) {
  const crumbs = [{ name: "Bonusfinder", path: "/" }];
  if (store) crumbs.push({ name: store.name, path: storePath(store) });
  if (category) {
    crumbs.push({
      name: category.label,
      path: store ? storeCategoryPath(store, category) : categoryPath(category),
    });
  }
  return crumbs;
}

// ---------------------------------------------------------------------------
// FAQ
// ---------------------------------------------------------------------------

const enDay = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Amsterdam",
  });
const enEuro = (n: number) => `€${n.toFixed(2)}`;
const enList = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

export function landingFaq(scope: LandingScope, data: LandingData): { nl: Faq; en: Faq } {
  const { store, category } = scope;
  const nl: Faq = [];
  const en: Faq = [];
  const catNl = category?.noun;
  const catEn = category ? categoryLabel(category.category as Category, "en").toLowerCase() : "";
  const periodNl =
    data.usualFrom && data.usualUntil
      ? ` De meeste lopen van ${dayLabel(data.usualFrom)} tot en met ${dayLabel(data.usualUntil)}.`
      : "";
  const periodEn =
    data.usualFrom && data.usualUntil
      ? ` Most run from ${enDay(data.usualFrom)} to ${enDay(data.usualUntil)}.`
      : "";

  if (data.total > 0 && store) {
    nl.push({
      q: category
        ? `Hoeveel aanbiedingen voor ${catNl} heeft ${store.name} deze week?`
        : `Hoeveel aanbiedingen heeft ${store.name} deze week?`,
      a: `${store.name} heeft deze week ${data.total} aanbiedingen${category ? ` voor ${catNl}` : ""}.${periodNl} Bonusfinder haalt ze drie keer per dag op bij ${store.name}.`,
    });
    en.push({
      q: category
        ? `How many ${catEn} deals does ${store.name} have this week?`
        : `How many deals does ${store.name} have this week?`,
      a: `${store.name} has ${data.total} deals${category ? ` on ${catEn}` : ""} this week.${periodEn} Bonusfinder collects them from ${store.name} three times a day.`,
    });
  }
  if (data.total > 0 && !store && category) {
    nl.push({
      q: `Bij welke supermarkt is ${catNl} deze week in de aanbieding?`,
      a: `Deze week bij ${listLabel(data.byStore.map((s) => `${s.name} (${s.count})`))}.`,
    });
    en.push({
      q: `Which supermarkets have ${catEn} on offer this week?`,
      a: `This week: ${enList(data.byStore.map((s) => `${s.name} (${s.count})`))}.`,
    });
  }
  if (data.biggestDiscount) {
    const d = data.biggestDiscount;
    nl.push({
      q: store ? `Wat is de grootste korting bij ${store.name} deze week?` : `Waar is de korting op ${catNl} het grootst?`,
      a: store ? `${d.percent}% korting op ${d.name}.` : `Bij ${d.store}: ${d.percent}% korting op ${d.name}.`,
    });
    en.push({
      q: store ? `What is the biggest discount at ${store.name} this week?` : `Where is the biggest discount on ${catEn}?`,
      a: store ? `${d.percent}% off ${d.name}.` : `At ${d.store}: ${d.percent}% off ${d.name}.`,
    });
  }
  if (data.cheapest) {
    const c = data.cheapest;
    nl.push({
      q: store ? `Wat is de goedkoopste aanbieding bij ${store.name}?` : `Wat is de goedkoopste aanbieding voor ${catNl}?`,
      a: `${c.name}${store ? "" : ` bij ${c.store}`} voor ${euroLabel(c.price)}.`,
    });
    en.push({
      q: store ? `What is the cheapest deal at ${store.name}?` : `What is the cheapest ${catEn} deal?`,
      a: `${c.name}${store ? "" : ` at ${c.store}`} for ${enEuro(c.price)}.`,
    });
  }
  if (store && !category) {
    nl.push({
      q: `Staan de ${store.name} aanbiedingen van volgende week al online?`,
      a:
        data.upcomingTotal > 0
          ? `Ja. Er staan al ${data.upcomingTotal} aanbiedingen voor volgende week klaar onder "Volgende week".`
          : `Nog niet. Zodra ${store.name} de folder van volgende week publiceert, staat die hier onder "Volgende week".`,
    });
    en.push({
      q: `Are next week's ${store.name} deals online yet?`,
      a:
        data.upcomingTotal > 0
          ? `Yes. ${data.upcomingTotal} deals for next week are already listed under "Next week".`
          : `Not yet. As soon as ${store.name} publishes next week's flyer, it appears here under "Next week".`,
    });
  }
  return { nl, en };
}

// ---------------------------------------------------------------------------
// Link sections below the feed (labels are rendered client-side per language)
// ---------------------------------------------------------------------------

export type LinkSectionKind =
  | "storeCategories"
  | "otherStores"
  | "categoryStores"
  | "otherCategories"
  | "storeOtherCategories"
  | "categoryOtherStores";

export interface LandingLink {
  href: string;
  /** Database slug: the link is labelled with the store's name. */
  storeSlug?: string;
  /** Category: the link is labelled with the category's name. */
  category?: Category;
  count?: number;
}

export interface LinkSection {
  kind: LinkSectionKind;
  links: LandingLink[];
}

type Counts = {
  byStore: Map<string, number>;
  byCategory: Map<Category, number>;
  byStoreCategory: Map<string, number>;
};

export function landingLinks({ store, category }: LandingScope, counts: Counts): LinkSection[] {
  const combo = (s: StorePage, c: CategoryPage) => counts.byStoreCategory.get(`${s.dbSlug}|${c.category}`) ?? 0;
  const storesWith = (c: CategoryPage, except?: StorePage) =>
    STORE_PAGES.filter((s) => s !== except && combo(s, c) > 0).map((s) => ({
      href: storeCategoryPath(s, c),
      storeSlug: s.dbSlug,
      count: combo(s, c),
    }));
  const categoriesAt = (s: StorePage, except?: CategoryPage) =>
    CATEGORY_PAGES.filter((c) => c !== except && combo(s, c) > 0).map((c) => ({
      href: storeCategoryPath(s, c),
      category: c.category,
      count: combo(s, c),
    }));

  if (store && category) {
    return [
      { kind: "storeOtherCategories", links: categoriesAt(store, category) },
      { kind: "categoryOtherStores", links: storesWith(category, store) },
    ];
  }
  if (store) {
    return [
      { kind: "storeCategories", links: categoriesAt(store) },
      {
        kind: "otherStores",
        links: STORE_PAGES.filter((s) => s !== store && (counts.byStore.get(s.dbSlug) ?? 0) > 0).map((s) => ({
          href: storePath(s),
          storeSlug: s.dbSlug,
          count: counts.byStore.get(s.dbSlug),
        })),
      },
    ];
  }
  return [
    { kind: "categoryStores", links: storesWith(category!) },
    {
      kind: "otherCategories",
      links: CATEGORY_PAGES.filter((c) => c !== category && (counts.byCategory.get(c.category) ?? 0) > 0).map(
        (c) => ({ href: categoryPath(c), category: c.category, count: counts.byCategory.get(c.category) }),
      ),
    },
  ];
}
