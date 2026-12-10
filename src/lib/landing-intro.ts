// src/lib/landing-intro.ts
// The top of a store/category page: the H1 with week number and dates, and the
// answer block under it (two or three sentences with the live numbers: how
// many offers, which week, the biggest discount). NL and EN; the page shows
// the active language. The <title> keeps "deze week" (landing-copy.ts). Pure.
import type { Category } from "@prisma/client";
import type { LandingData } from "@/lib/queries/landing";
import type { LandingScope } from "@/lib/landing-copy";
import { categoryLabel } from "@/lib/categories";
import { SCRAPE_FREQUENCY } from "@/lib/config";
import { CATEGORY_PAGES, dayRangeLabel, dealsPhrase, isoWeek, urlLabel } from "@/lib/seo";
import { productPhrase } from "@/lib/offer-text";

/** The answer block's first sentence must fit a search snippet. */
export const INTRO_FIRST_SENTENCE_MAX = 160;
/** Later sentences longer than this are left out. */
const SENTENCE_MAX = 160;

export interface IntroText {
  h1: string;
  /** Two or three sentences, the first one naming the store and/or category. */
  answer: string;
}

export interface LandingIntro {
  /** ISO week the page's offers run in (the most common validity window). */
  week: number;
  nl: IntroText;
  en: IntroText;
}

const count = (n: number, locale: "nl" | "en") => n.toLocaleString(locale === "en" ? "en-GB" : "nl-NL");
/** The first sentence always; later ones only when they fit SENTENCE_MAX. */
const keep = (first: string, ...rest: Array<string | null>) =>
  [first, ...rest.filter((s): s is string => !!s && s.length <= SENTENCE_MAX)].join(" ");

/**
 * The H1 and answer block. A page with no offers this week (GSC indexing task
 * I2: store and category pages stay indexable then) says so, with the week and
 * dates of the site-wide offers (`siteWindow`, from all current offers). Null
 * when there is nothing to date it by: the page keeps the feed's own heading.
 */
export function landingIntro(
  scope: LandingScope,
  data: LandingData,
  siteWindow?: { from: string; until: string } | null,
): LandingIntro | null {
  if (data.total === 0) return siteWindow ? emptyWeekIntro(scope, siteWindow) : null;
  if (!data.usualFrom || !data.usualUntil) return null;
  const { store, category } = scope;
  const week = isoWeek(data.usualFrom);
  const rangeNl = dayRangeLabel(data.usualFrom, data.usualUntil, "nl");
  const rangeEn = dayRangeLabel(data.usualFrom, data.usualUntil, "en");
  const n = data.total;
  const nNl = count(n, "nl");
  const nEn = count(n, "en");
  const offersNl = n === 1 ? "aanbieding" : "aanbiedingen";
  const dealsEn = n === 1 ? "deal" : "deals";
  const noun = category?.noun ?? "";
  const catEn = category ? categoryLabel(category.category as Category, "en").toLowerCase() : "";
  const stores = data.byStore.length;

  let h1Nl: string;
  let h1En: string;
  let firstNl: string;
  let firstEn: string;
  if (store && category) {
    h1Nl = `${dealsPhrase(category)} bij ${store.name} in week ${week} (${rangeNl})`;
    h1En = `${capitalise(catEn)} deals at ${store.name} in week ${week} (${rangeEn})`;
    firstNl = `${store.name} heeft in week ${week} (${rangeNl}) ${nNl} ${offersNl} voor ${noun}.`;
    firstEn = `${store.name} has ${nEn} ${catEn} ${dealsEn} in week ${week} (${rangeEn}).`;
  } else if (store) {
    h1Nl = `${store.name} ${store.dealWord} week ${week} (${rangeNl})`;
    h1En = `${store.name} deals week ${week} (${rangeEn})`;
    const what = store.dealWord === "bonus" ? `bonus${offersNl}` : offersNl;
    firstNl = `${store.name} heeft in week ${week} (${rangeNl}) ${nNl} ${what}.`;
    firstEn = `${store.name} has ${nEn} ${dealsEn} in week ${week} (${rangeEn}).`;
  } else {
    h1Nl = `${dealsPhrase(category!)} in week ${week} (${rangeNl})`;
    h1En = `${capitalise(catEn)} deals in week ${week} (${rangeEn})`;
    const where = `${stores} ${stores === 1 ? "supermarkt" : "supermarkten"}`;
    firstNl = `In week ${week} (${rangeNl}) ${n === 1 ? "is" : "zijn"} er ${nNl} ${offersNl} voor ${noun} bij ${where}.`;
    firstEn = `In week ${week} (${rangeEn}) there ${n === 1 ? "is" : "are"} ${nEn} ${catEn} ${dealsEn} at ${stores} ${stores === 1 ? "supermarket" : "supermarkets"}.`;
  }

  const d = data.biggestDiscount;
  const product = d ? productPhrase(d.name) : "";
  const discountNl = d && (store ? `De grootste korting is ${d.percent}% op ${product}.` : `De grootste korting is ${d.percent}% op ${product}, bij ${d.store}.`);
  const discountEn = d && (store ? `The biggest discount is ${d.percent}% off ${product}.` : `The biggest discount is ${d.percent}% off ${product}, at ${d.store}.`);
  const sourceNl = `Bonusfinder haalt de aanbiedingen ${SCRAPE_FREQUENCY.nl} op bij ${store ? store.name : "de supermarkten"}.`;
  const sourceEn = `Bonusfinder collects the deals from ${store ? store.name : "the supermarkets"} ${SCRAPE_FREQUENCY.en}.`;

  return {
    week,
    nl: { h1: h1Nl, answer: keep(firstNl, discountNl, sourceNl) },
    en: { h1: h1En, answer: keep(firstEn, discountEn, sourceEn) },
  };
}

/** "Er zijn deze week geen aanbiedingen": only what the data says, no guess about why. */
function emptyWeekIntro(scope: LandingScope, window: { from: string; until: string }): LandingIntro {
  const { store, category } = scope;
  const week = isoWeek(window.from);
  const rangeNl = dayRangeLabel(window.from, window.until, "nl");
  const rangeEn = dayRangeLabel(window.from, window.until, "en");
  const noun = category?.noun ?? "";
  const catEn = category ? categoryLabel(category.category as Category, "en").toLowerCase() : "";

  let h1Nl: string;
  let h1En: string;
  let firstNl: string;
  let firstEn: string;
  if (store && category) {
    h1Nl = `${dealsPhrase(category)} bij ${store.name} in week ${week} (${rangeNl})`;
    h1En = `${capitalise(catEn)} deals at ${store.name} in week ${week} (${rangeEn})`;
    firstNl = `${store.name} heeft in week ${week} (${rangeNl}) geen aanbiedingen voor ${noun} op Bonusfinder.`;
    firstEn = `${store.name} has no ${catEn} deals on Bonusfinder in week ${week} (${rangeEn}).`;
  } else if (store) {
    h1Nl = `${store.name} ${store.dealWord} week ${week} (${rangeNl})`;
    h1En = `${store.name} deals week ${week} (${rangeEn})`;
    const what = store.dealWord === "bonus" ? "bonusaanbiedingen" : "aanbiedingen";
    firstNl = `${store.name} heeft in week ${week} (${rangeNl}) geen ${what} op Bonusfinder.`;
    firstEn = `${store.name} has no deals on Bonusfinder in week ${week} (${rangeEn}).`;
  } else {
    h1Nl = `${dealsPhrase(category!)} in week ${week} (${rangeNl})`;
    h1En = `${capitalise(catEn)} deals in week ${week} (${rangeEn})`;
    firstNl = `In week ${week} (${rangeNl}) staan er bij geen enkele supermarkt aanbiedingen voor ${noun} op Bonusfinder.`;
    firstEn = `In week ${week} (${rangeEn}) Bonusfinder has no ${catEn} deals at any supermarket.`;
  }
  const sourceNl = `Bonusfinder haalt de aanbiedingen ${SCRAPE_FREQUENCY.nl} op bij ${store ? store.name : "de supermarkten"}.`;
  const sourceEn = `Bonusfinder collects the deals from ${store ? store.name : "the supermarkets"} ${SCRAPE_FREQUENCY.en}.`;
  return {
    week,
    nl: { h1: h1Nl, answer: keep(firstNl, sourceNl) },
    en: { h1: h1En, answer: keep(firstEn, sourceEn) },
  };
}

/** Current-offer counts across the site (getBrowseCounts). */
export type SiteCounts = {
  byStore: Map<string, number>;
  byCategory: Map<Category, number>;
  /** Key: `${storeSlug}|${category}`. */
  byStoreCategory: Map<string, number>;
};

const pct = (part: number, whole: number) => {
  const p = Math.round((part / whole) * 100);
  return p < 1 ? null : p;
};
const listNl = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} en ${items[items.length - 1]}`;
const listEn = (items: string[]) =>
  items.length <= 1 ? items.join("") : items.length === 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/**
 * Two or three sentences with this week's numbers for the page's "in cijfers"
 * section: where the offers are, and how they compare with the whole site.
 * Empty when the page has no offers.
 */
export function landingFigures(
  scope: LandingScope,
  data: LandingData,
  counts: SiteCounts,
  week: number,
): { nl: string[]; en: string[] } {
  const { store, category } = scope;
  const nl: string[] = [];
  const en: string[] = [];
  if (data.total === 0) return { nl, en };
  const fmtNl = (x: number) => x.toLocaleString("nl-NL");
  const fmtEn = (x: number) => x.toLocaleString("en-GB");
  const siteTotal = [...counts.byStore.values()].reduce((a, b) => a + b, 0);
  const catEn = (c: Category) => categoryLabel(c, "en").toLowerCase();

  if (store && category) {
    const catTotal = counts.byCategory.get(category.category) ?? data.total;
    const ranked = [...counts.byStoreCategory.entries()]
      .filter(([k, v]) => k.endsWith(`|${category.category}`) && v > 0)
      .sort((a, b) => b[1] - a[1]);
    const rank = ranked.findIndex(([k]) => k === `${store.dbSlug}|${category.category}`) + 1;
    nl.push(`In week ${week} heeft ${store.name} ${fmtNl(data.total)} van de ${fmtNl(catTotal)} aanbiedingen voor ${category.noun} bij alle supermarkten.`);
    en.push(`${store.name} has ${fmtEn(data.total)} of the ${fmtEn(catTotal)} ${catEn(category.category)} deals at all supermarkets in week ${week}.`);
    if (rank > 0 && ranked.length > 1) {
      nl.push(`Daarmee staat ${store.name} op plaats ${rank} van de ${ranked.length} supermarkten met aanbiedingen voor ${category.noun}.`);
      en.push(`That puts ${store.name} at number ${rank} of the ${ranked.length} supermarkets with ${catEn(category.category)} deals.`);
    }
  } else if (store) {
    const top = data.byCategory
      .map((r) => ({ page: CATEGORY_PAGES.find((p) => p.category === r.category), count: r.count }))
      .filter((r): r is { page: (typeof CATEGORY_PAGES)[number]; count: number } => !!r.page)
      .slice(0, 3);
    if (top.length > 0) {
      // Category labels, not nouns: "bier, wijn en sterke drank" in a list reads as three items.
      nl.push(`De meeste ${store.name} aanbiedingen in week ${week} zijn in de categorieën ${listNl(top.map((r) => `${categoryLabel(r.page.category, "nl").toLowerCase()} (${fmtNl(r.count)})`))}.`);
      en.push(`Most ${store.name} deals in week ${week} are in ${listEn(top.map((r) => `${catEn(r.page.category)} (${fmtEn(r.count)})`))}.`);
    }
    const share = siteTotal > 0 ? pct(data.total, siteTotal) : null;
    if (share) {
      nl.push(`Met ${fmtNl(data.total)} aanbiedingen heeft ${store.name} ${share}% van alle ${fmtNl(siteTotal)} aanbiedingen die deze week op Bonusfinder staan.`);
      en.push(`With ${fmtEn(data.total)} deals, ${store.name} has ${share}% of all ${fmtEn(siteTotal)} deals on Bonusfinder this week.`);
    }
  } else if (category) {
    const [first, ...rest] = data.byStore;
    const k = data.byStore.length;
    nl.push(`In week ${week} zijn ${fmtNl(data.total)} aanbiedingen voor ${category.noun} actief bij ${k} ${k === 1 ? "supermarkt" : "supermarkten"}; ${first.name} heeft er ${fmtNl(first.count)}.`);
    en.push(`In week ${week}, ${fmtEn(data.total)} ${catEn(category.category)} deals are running at ${k} ${k === 1 ? "supermarket" : "supermarkets"}; ${first.name} has ${fmtEn(first.count)} of them.`);
    const next = rest.slice(0, 2);
    if (next.length > 0) {
      nl.push(`Daarna volgen ${listNl(next.map((s) => `${s.name} (${fmtNl(s.count)})`))}.`);
      en.push(`${listEn(next.map((s) => `${s.name} (${fmtEn(s.count)})`))} come next.`);
    }
    const share = siteTotal > 0 ? pct(data.total, siteTotal) : null;
    if (share) {
      nl.push(`Aanbiedingen voor ${category.noun} zijn ${share}% van alle ${fmtNl(siteTotal)} aanbiedingen deze week.`);
      en.push(`${capitalise(catEn(category.category))} deals are ${share}% of all ${fmtEn(siteTotal)} deals this week.`);
    }
  }
  return { nl, en };
}

/** Where the page's offers come from: the store's own offers page, or the stores in general. */
export function landingSource(scope: LandingScope): { href: string; label: string } | null {
  return scope.store ? { href: scope.store.offersUrl, label: urlLabel(scope.store.offersUrl) } : null;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
