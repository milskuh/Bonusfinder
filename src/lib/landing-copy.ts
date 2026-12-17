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
  dealsPhrase,
  euroLabel,
  listLabel,
  metaDescription,
  metaTitle as brandedTitle,
  nounTitle,
  storeCategoryPath,
  storeByDbSlug,
  storePath,
  type CategoryPage,
  type StorePage,
} from "@/lib/seo";
import { getIndexability } from "@/lib/indexability";
import { multiBuyNl, parseMultiBuy, productPhrase } from "@/lib/offer-text";
import { SCRAPE_FREQUENCY } from "@/lib/config";
import { FEED_PAGE_SIZE, feedPageCount } from "@/lib/offers-query";

export interface LandingScope {
  store?: StorePage;
  category?: CategoryPage;
}

export type Faq = Array<{ q: string; a: string }>;

export const scopePath = ({ store, category }: LandingScope) =>
  store && category ? storeCategoryPath(store, category) : store ? storePath(store) : categoryPath(category!);

/** Page `n` of a store/category page: /albert-heijn?pagina=2 (page 1 is the plain path). */
export const scopePagePath = (scope: LandingScope, n: number) =>
  n > 1 ? `${scopePath(scope)}?pagina=${n}` : scopePath(scope);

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
export function landingMetaTitle({ store, category }: LandingScope, page = 1): string {
  // Page 2 and further: "…, pagina 2" on every candidate, so each page has its own title.
  const metaTitle = (...candidates: string[]) =>
    brandedTitle(...candidates.map((c) => (page > 1 ? `${c}, pagina ${page}` : c)));
  if (store && category) {
    return metaTitle(
      `${dealsPhrase(category)} bij ${store.name} deze week`,
      `${dealsPhrase(category)} bij ${store.name}`,
      `${nounTitle(category)} bij ${store.name}`,
    );
  }
  if (store) {
    return store.searchPhrase
      ? metaTitle(
          `${store.searchPhrase} deze week: alle ${store.name} aanbiedingen`,
          `${store.searchPhrase} deze week: alle aanbiedingen`,
          `${store.searchPhrase} deze week`,
        )
      : metaTitle(`${store.name} aanbiedingen en folder deze week`, `${store.name} aanbiedingen deze week`);
  }
  const keyword = `${dealsPhrase(category!)} deze week`;
  return metaTitle(`${keyword} bij alle supermarkten`, keyword);
}

/** Meta description, at most DESCRIPTION_MAX characters, keyword first. */
export function landingDescription(scope: LandingScope, data: LandingData, page = 1): string {
  const { store, category } = scope;
  const until = data.usualUntil ? `Geldig t/m ${dayLabel(data.usualUntil)}.` : "";
  const fresh = [`${capitalise(SCRAPE_FREQUENCY.nl)} bijgewerkt.`, "Elke dag bijgewerkt."];
  if (page > 1) {
    // "Albert Heijn bonus deze week, pagina 2 van 13: aanbiedingen 25 t/m 48 van de 292."
    const keyword = store && category
      ? `${dealsPhrase(category)} bij ${store.name} deze week`
      : store
        ? `${store.searchPhrase ?? `${store.name} aanbiedingen`} deze week`
        : `${dealsPhrase(category!)} deze week`;
    const from = (page - 1) * FEED_PAGE_SIZE + 1;
    const to = Math.min(page * FEED_PAGE_SIZE, data.total);
    return metaDescription(
      `${keyword}, pagina ${page} van ${feedPageCount(data.total)}: aanbiedingen ${from} t/m ${to} van de ${data.total}.`,
      until,
      fresh,
    );
  }
  if (store && category) {
    const keyword = `${dealsPhrase(category)} bij ${store.name} deze week`;
    return data.total > 0
      ? metaDescription(`${keyword}: ${data.total} acties met prijzen en kortingen op een rij.`, until, fresh)
      : metaDescription(`${keyword} op check de bonus: prijzen, kortingen en acties.`, fresh);
  }
  if (store) {
    const keyword = `${store.searchPhrase ?? `${store.name} aanbiedingen`} deze week`;
    return data.total > 0
      ? metaDescription(`${keyword}: alle ${data.total} acties met prijzen, kortingen en 1+1 gratis op een rij.`, until, fresh)
      : metaDescription(`${keyword} op check de bonus: prijzen, kortingen en acties uit de folder.`, fresh[0]);
  }
  const keyword = `${dealsPhrase(category!)} deze week`;
  const names = data.byStore.map((s) => s.name);
  const storeList = names.length > 3 ? `${names.slice(0, 3).join(", ")} en meer` : listLabel(names);
  return data.total > 0
    ? metaDescription(`${keyword}: ${data.total} acties bij ${storeList}.`, [
        "Vergelijk prijzen en kortingen van alle supermarkten op één plek.",
        "Vergelijk alle supermarkten op één plek.",
      ])
    : metaDescription(`${keyword} bij alle supermarkten op één plek.`, `${capitalise(SCRAPE_FREQUENCY.nl)} bijgewerkt op check de bonus.`);
}

export function landingCrumbs({ store, category }: LandingScope) {
  const crumbs = [{ name: "Check de bonus", path: "/" }];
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

/** Longest answers an AI snippet takes whole: the first sentence must fit. */
export const FAQ_FIRST_SENTENCE_MAX = 160;

/** The first candidate that fits in FAQ_FIRST_SENTENCE_MAX, else the last (shortest). */
function fit(...candidates: string[]): string {
  return candidates.find((c) => c.length <= FAQ_FIRST_SENTENCE_MAX) ?? candidates[candidates.length - 1];
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The FAQ below the feed, in NL and EN. Every answer opens with a complete
 * sentence that repeats the question's subject (store and/or category) and its
 * key word, so it still makes sense when quoted on its own; that first sentence
 * stays within FAQ_FIRST_SENTENCE_MAX characters. Raw data is cleaned first:
 * no footnote stars, no promo labels as product names, and a multi-buy price
 * ("2 voor € 3,99") is named as such. The FAQPage structured data uses the NL
 * list, so the visible text and the markup can't drift apart.
 */
export function landingFaq(scope: LandingScope, data: LandingData): { nl: Faq; en: Faq } {
  const { store, category } = scope;
  const nl: Faq = [];
  const en: Faq = [];
  const catNl = category?.noun ?? "";
  const catEn = category ? categoryLabel(category.category as Category, "en").toLowerCase() : "";
  const periodNl =
    data.usualFrom && data.usualUntil
      ? ` De meeste lopen van ${dayLabel(data.usualFrom)} tot en met ${dayLabel(data.usualUntil)}.`
      : "";
  const periodEn =
    data.usualFrom && data.usualUntil
      ? ` Most run from ${enDay(data.usualFrom)} to ${enDay(data.usualUntil)}.`
      : "";
  // "bij Albert Heijn" / "op groente bij Albert Heijn" / "op groente".
  const whereNl = store && category ? `op ${catNl} bij ${store.name}` : store ? `bij ${store.name}` : `op ${catNl}`;
  const whereEn = store && category ? `on ${catEn} at ${store.name}` : store ? `at ${store.name}` : `on ${catEn}`;

  if (data.total > 0 && store) {
    nl.push({
      q: category
        ? `Hoeveel aanbiedingen voor ${catNl} heeft ${store.name} deze week?`
        : `Hoeveel aanbiedingen heeft ${store.name} deze week?`,
      a: `${store.name} heeft deze week ${data.total} aanbiedingen${category ? ` voor ${catNl}` : ""}.${periodNl} Check de bonus haalt ze ${SCRAPE_FREQUENCY.nl} op bij ${store.name}.`,
    });
    en.push({
      q: category
        ? `How many ${catEn} deals does ${store.name} have this week?`
        : `How many deals does ${store.name} have this week?`,
      a: `${store.name} has ${data.total} deals${category ? ` on ${catEn}` : ""} this week.${periodEn} Check de bonus collects them from ${store.name} ${SCRAPE_FREQUENCY.en}.`,
    });
  }

  if (data.total > 0 && !store && category && data.byStore.length > 0) {
    // Supermarkets only; Gall & Gall, a drinks shop, gets its own sentence (CLAUDE.md).
    const isShop = (slug: string) => !!storeByDbSlug(slug)?.drinksShop;
    const supermarkets = data.byStore.filter((s) => !isShop(s.slug));
    const shops = data.byStore.filter((s) => isShop(s.slug));
    const shopNl = shops.map((s) => ` Drankwinkel ${s.name} heeft er deze week ${s.count}.`).join("");
    const shopEn = shops.map((s) => ` The drinks shop ${s.name} has ${s.count} this week.`).join("");
    const [first, second] = supermarkets;
    const n = supermarkets.length;
    const total = data.total - shops.reduce((a, s) => a + s.count, 0);
    const all = supermarkets.map((s) => `${s.name} (${s.count})`);
    const restNl = n > 2 ? ` Per supermarkt: ${listLabel(all)}.` : "";
    const restEn = n > 2 ? ` By supermarket: ${enList(all)}.` : "";
    nl.push({
      q: `Welke supermarkten hebben ${catNl} deze week in de aanbieding?`,
      a:
        (n === 0
          ? `Aanbiedingen voor ${catNl} zijn er deze week bij geen enkele supermarkt.`
          : n === 1
            ? `Aanbiedingen voor ${catNl} zijn er deze week alleen bij ${first.name}: ${total} acties.`
            : fit(
                `Aanbiedingen voor ${catNl} zijn er deze week bij ${n} supermarkten: ${total} acties, waarvan de meeste bij ${first.name} (${first.count}) en ${second.name} (${second.count}).`,
                `Aanbiedingen voor ${catNl} zijn er deze week bij ${n} supermarkten: ${total} acties.`,
              )) +
        restNl +
        shopNl,
    });
    en.push({
      q: `Which supermarkets have ${catEn} on offer this week?`,
      a:
        (n === 0
          ? `${capitalise(catEn)} deals run at no supermarket this week.`
          : n === 1
            ? `${capitalise(catEn)} deals run at only one supermarket this week, ${first.name}: ${total} deals.`
            : fit(
                `${capitalise(catEn)} deals run at ${n} supermarkets this week: ${total} deals, most of them at ${first.name} (${first.count}) and ${second.name} (${second.count}).`,
                `${capitalise(catEn)} deals run at ${n} supermarkets this week: ${total} deals.`,
              )) +
        restEn +
        shopEn,
    });
  }

  if (data.biggestDiscount) {
    const d = data.biggestDiscount;
    const product = productPhrase(d.name);
    const hasPrices = d.salePrice != null && d.originalPrice != null;
    const lead = `De grootste korting ${whereNl} deze week is ${d.percent}% op ${product}`;
    const leadEn = `The biggest discount ${whereEn} this week is ${d.percent}% off ${product}`;
    // For a product name too long for one snippet: the product moves to a second sentence.
    const shortNl = `De grootste korting ${whereNl} deze week is ${d.percent}%${store ? "" : `, bij ${d.store}`}. ${d.store} geeft die korting op ${product}.`;
    const shortEn = `The biggest discount ${whereEn} this week is ${d.percent}%${store ? "" : `, at ${d.store}`}. ${d.store} gives it on ${product}.`;
    nl.push({
      q: store
        ? category
          ? `Wat is de grootste korting op ${catNl} bij ${store.name} deze week?`
          : `Wat is de grootste korting bij ${store.name} deze week?`
        : `Waar is de korting op ${catNl} het grootst?`,
      a: store
        ? fit(`${lead}, geldig t/m ${dayLabel(d.until)}.`, `${lead}.`, shortNl)
        : fit(
            hasPrices
              ? `${lead} bij ${d.store}, voor ${euroLabel(d.salePrice!)} in plaats van ${euroLabel(d.originalPrice!)}.`
              : `${lead} bij ${d.store}, geldig t/m ${dayLabel(d.until)}.`,
            `${lead} bij ${d.store}.`,
            shortNl,
          ),
    });
    en.push({
      q: store
        ? category
          ? `What is the biggest discount on ${catEn} at ${store.name} this week?`
          : `What is the biggest discount at ${store.name} this week?`
        : `Where is the biggest discount on ${catEn}?`,
      a: store
        ? fit(`${leadEn}, valid until ${enDay(d.until)}.`, `${leadEn}.`, shortEn)
        : fit(
            hasPrices
              ? `${leadEn} at ${d.store}, for ${enEuro(d.salePrice!)} instead of ${enEuro(d.originalPrice!)}.`
              : `${leadEn} at ${d.store}, valid until ${enDay(d.until)}.`,
            `${leadEn} at ${d.store}.`,
            shortEn,
          ),
    });
  }

  if (data.cheapest) {
    const c = data.cheapest;
    const product = productPhrase(c.name);
    const multi = parseMultiBuy(c.offerText);
    const priceNl = multi ? `: ${multiBuyNl(multi)}` : ` voor ${euroLabel(c.price)}`;
    const priceEn = multi ? `: ${multi.count} for ${enEuro(multi.price)}` : ` for ${enEuro(c.price)}`;
    const forNl = store && category ? `voor ${catNl} bij ${store.name}` : store ? `bij ${store.name}` : `voor ${catNl}`;
    const forEn = store && category ? `${catEn} deal at ${store.name}` : store ? `deal at ${store.name}` : `${catEn} deal`;
    const at = (word: string) => (store ? "" : `, ${word} ${c.store}`);
    nl.push({
      q: `Wat is de goedkoopste aanbieding ${forNl}?`,
      a: fit(
        `De goedkoopste aanbieding ${forNl} deze week is ${product}${store ? "" : ` bij ${c.store}`}${priceNl}.`,
        `De goedkoopste aanbieding ${forNl} deze week ${multi ? `is ${multiBuyNl(multi)}` : `kost ${euroLabel(c.price)}`}${at("bij")}. Het gaat om ${product}.`,
      ),
    });
    en.push({
      q: `What is the cheapest ${forEn}?`,
      a: fit(
        `The cheapest ${forEn} this week is ${product}${store ? "" : ` at ${c.store}`}${priceEn}.`,
        `The cheapest ${forEn} this week ${multi ? `is ${multi.count} for ${enEuro(multi.price)}` : `costs ${enEuro(c.price)}`}${at("at")}. It is ${product}.`,
      ),
    });
  }

  if (store && !category) {
    const q = nextWeekFaq(store, data.upcomingTotal, false);
    nl.push(q.nl);
    en.push(q.en);
  }
  return { nl, en };
}

/**
 * "Staan de Albert Heijn aanbiedingen van volgende week al online?", on the
 * store page (`onPage` false: the offers are under "Volgende week") and on
 * /<winkel>/volgende-week itself (`onPage` true). `online`: how many of next
 * week's offers are in. The publication moment only where the store says it
 * (StorePage.nextWeekOnline).
 */
export function nextWeekFaq(store: StorePage, online: number, onPage: boolean): { nl: Faq[number]; en: Faq[number] } {
  const when = store.nextWeekOnline;
  const whereNl = onPage ? "op deze pagina" : `hier onder "Volgende week"`;
  const whereEn = onPage ? "on this page" : `here under "Next week"`;
  return {
    nl: {
      q: `Staan de ${store.name} aanbiedingen van volgende week al online?`,
      a:
        online > 0
          ? `De ${store.name} aanbiedingen van volgende week staan al online: ${online} acties, ${onPage ? "hierboven op deze pagina" : `te vinden onder "Volgende week"`}.`
          : when
            ? `De ${store.name} aanbiedingen van volgende week staan nog niet online; ${store.name} publiceert de nieuwe folder meestal op ${when.nl}.`
            : `De ${store.name} aanbiedingen van volgende week staan nog niet online. Zodra ${store.name} de nieuwe folder publiceert, staan ze ${whereNl}.`,
    },
    en: {
      q: `Are next week's ${store.name} deals online yet?`,
      a:
        online > 0
          ? `Next week's ${store.name} deals are online: ${online} deals, ${onPage ? "above on this page" : `listed under "Next week"`}.`
          : when
            ? `Next week's ${store.name} deals are not online yet; ${store.name} usually publishes the new flyer on ${when.en}.`
            : `Next week's ${store.name} deals are not online yet. As soon as ${store.name} publishes the new flyer, they appear ${whereEn}.`,
    },
  };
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
  // Links only to store × category pages that may be indexed (GSC indexing task
  // I6): Google shouldn't spend crawl time on noindex pages, and a combination
  // the store doesn't sell is a 404. The rest stay reachable through the feed's
  // filters, which change the URL without an <a href> (offers-feed.tsx).
  const combo = (s: StorePage, c: CategoryPage) => {
    const offers = counts.byStoreCategory.get(`${s.dbSlug}|${c.category}`) ?? 0;
    return getIndexability({ kind: "landing", store: s, category: c, offers }) === "index" ? offers : 0;
  };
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
