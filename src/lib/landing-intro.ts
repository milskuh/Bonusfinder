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
import { dayRangeLabel, dealsPhrase, isoWeek } from "@/lib/seo";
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

/** Null when the page has no offers this week: it then keeps the feed's own heading. */
export function landingIntro(scope: LandingScope, data: LandingData): LandingIntro | null {
  if (data.total === 0 || !data.usualFrom || !data.usualUntil) return null;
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

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
