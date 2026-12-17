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
import {
  CATEGORY_PAGES,
  STORE_PAGES,
  dayNL,
  dayRangeLabel,
  dealsPhrase,
  isSupermarket,
  isoWeek,
  isoWeekDays,
  storeByDbSlug,
  urlLabel,
  type CategoryPage,
  type StorePage,
} from "@/lib/seo";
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

/** How a page names its week: "week 51 (14 t/m 20 december 2026)", with and without "in". */
export interface WeekWords {
  /** This week's ISO week number. */
  week: number;
  nl: string;
  inNl: string;
  en: string;
  inEn: string;
}

const DAY_MS = 86_400_000;

/**
 * Which week a page's offers are dated by. The number is always this week's
 * (`today`'s ISO week): the page shows the offers running now, so an older
 * week number is not relevant. `window`: a store's own folder (usualWindow),
 * shown with its own dates. Without one (pages over every store, whose
 * folders start on different days) the dates are this week's Monday to Sunday.
 * A folder longer than a week that began in an earlier week is dated from its
 * start: "sinds week 49 (30 november t/m 20 december 2026)", never week 51
 * with November dates.
 */
export function weekWords(today: string, window?: { from: string; until: string } | null): WeekWords {
  const thisWeek = isoWeekDays(today);
  const w = window ?? thisWeek;
  const rangeNl = dayRangeLabel(w.from, w.until, "nl");
  const rangeEn = dayRangeLabel(w.from, w.until, "en");
  const week = isoWeek(today);
  const days = Math.round((Date.parse(w.until) - Date.parse(w.from)) / DAY_MS) + 1;
  if (w.from < thisWeek.from && days > 7) {
    const nl = `sinds week ${isoWeek(w.from)} (${rangeNl})`;
    const en = `since week ${isoWeek(w.from)} (${rangeEn})`;
    return { week, nl, inNl: nl, en, inEn: en };
  }
  return {
    week,
    nl: `week ${week} (${rangeNl})`,
    inNl: `in week ${week} (${rangeNl})`,
    en: `week ${week} (${rangeEn})`,
    inEn: `in week ${week} (${rangeEn})`,
  };
}

/**
 * The H1 and answer block, dated by weekWords. A page with no offers this
 * week (GSC indexing task I2: store and category pages stay indexable then)
 * says so, when the site has offers this week (`siteWindow`, from all current
 * offers). Null otherwise: the page keeps the feed's own heading.
 */
export function landingIntro(
  scope: LandingScope,
  data: LandingData,
  siteWindow?: { from: string; until: string } | null,
  /** Current offers per store and category: a store × category page compares itself with them. */
  counts?: SiteCounts | null,
  now = new Date(),
): LandingIntro | null {
  const today = dayNL(now);
  if (data.total === 0) return siteWindow ? emptyWeekIntro(scope, weekWords(today)) : null;
  if (!data.usualFrom || !data.usualUntil) return null;
  const { store, category } = scope;
  const when = weekWords(today, store ? { from: data.usualFrom, until: data.usualUntil } : null);
  const week = when.week;
  const n = data.total;
  const nNl = count(n, "nl");
  const nEn = count(n, "en");
  const offersNl = n === 1 ? "aanbieding" : "aanbiedingen";
  const dealsEn = n === 1 ? "deal" : "deals";
  const noun = category?.noun ?? "";
  const catEn = category ? categoryLabel(category.category as Category, "en").toLowerCase() : "";

  let h1Nl: string;
  let h1En: string;
  let firstNl: string;
  let firstEn: string;
  let extraNl: string | null = null;
  let extraEn: string | null = null;
  if (store && category) {
    h1Nl = `${dealsPhrase(category)} bij ${store.name} ${when.inNl}`;
    h1En = `${capitalise(catEn)} deals at ${store.name} ${when.inEn}`;
    firstNl = `${store.name} heeft ${when.inNl} ${nNl} ${offersNl} voor ${noun}.`;
    firstEn = `${store.name} has ${nEn} ${catEn} ${dealsEn} ${when.inEn}.`;
    // "…, na Aldi (22) de meeste.": in the first sentence when it fits, else right after it.
    const cmp = counts ? comboComparison(store, category, n, counts) : null;
    if (cmp) {
      const joinNl = firstNl.replace(/\.$/, cmp.nl.clause);
      const joinEn = firstEn.replace(/\.$/, cmp.en.clause);
      if (joinNl.length <= INTRO_FIRST_SENTENCE_MAX) firstNl = joinNl;
      else extraNl = cmp.nl.sentence;
      if (joinEn.length <= INTRO_FIRST_SENTENCE_MAX) firstEn = joinEn;
      else extraEn = cmp.en.sentence;
    }
  } else if (store) {
    h1Nl = `${store.name} ${store.dealWord} ${when.nl}`;
    h1En = `${store.name} deals ${when.en}`;
    const what = store.dealWord === "bonus" ? `bonus${offersNl}` : offersNl;
    firstNl = `${store.name} heeft ${when.inNl} ${nNl} ${what}.`;
    firstEn = `${store.name} has ${nEn} ${dealsEn} ${when.inEn}.`;
  } else {
    h1Nl = `${dealsPhrase(category!)} ${when.inNl}`;
    h1En = `${capitalise(catEn)} deals ${when.inEn}`;
    const slugs = data.byStore.map((s) => s.slug);
    firstNl = `${capitalise(when.inNl)} ${n === 1 ? "is" : "zijn"} er ${nNl} ${offersNl} voor ${noun} bij ${storesLabel(slugs, "nl")}.`;
    firstEn = `${capitalise(when.inEn)} there ${n === 1 ? "is" : "are"} ${nEn} ${catEn} ${dealsEn} at ${storesLabel(slugs, "en")}.`;
  }

  const d = data.biggestDiscount;
  const product = d ? productPhrase(d.name) : "";
  const discountNl = d && (store ? `De grootste korting is ${d.percent}% op ${product}.` : `De grootste korting is ${d.percent}% op ${product}, bij ${d.store}.`);
  const discountEn = d && (store ? `The biggest discount is ${d.percent}% off ${product}.` : `The biggest discount is ${d.percent}% off ${product}, at ${d.store}.`);
  const sourceNl = `Check de bonus haalt de aanbiedingen ${SCRAPE_FREQUENCY.nl} op bij ${store ? store.name : "de supermarkten"}.`;
  const sourceEn = `Check de bonus collects the deals from ${store ? store.name : "the supermarkets"} ${SCRAPE_FREQUENCY.en}.`;

  return {
    week,
    nl: { h1: h1Nl, answer: keep(firstNl, extraNl, discountNl, sourceNl) },
    en: { h1: h1En, answer: keep(firstEn, extraEn, discountEn, sourceEn) },
  };
}

/**
 * "8 supermarkten en Gall & Gall", "3 supermarkten": Gall & Gall is a drinks
 * shop and isn't counted as a supermarket (CLAUDE.md). `slugs`: Supermarket.slug.
 */
export function storesLabel(slugs: string[], locale: "nl" | "en"): string {
  const shops = slugs.map((s) => storeByDbSlug(s)).filter((s): s is StorePage => !!s?.drinksShop);
  const k = slugs.length - shops.length;
  const supermarkets =
    k === 0 ? "" : locale === "en" ? `${k} ${k === 1 ? "supermarket" : "supermarkets"}` : `${k} ${k === 1 ? "supermarkt" : "supermarkten"}`;
  return [supermarkets, ...shops.map((s) => s.name)].filter(Boolean).join(locale === "en" ? " and " : " en ");
}

type Comparison = { clause: string; sentence: string };

/**
 * How a store × category page compares with the other stores this week (GSC
 * indexing task I7), from the current-offer counts: as the end of the answer's
 * first sentence (`clause`, ", na Aldi (22) de meeste.") or, when that gets too
 * long, as a sentence of its own. A supermarket is compared with the other
 * supermarkets only; Gall & Gall is kept apart (CLAUDE.md) and named next to
 * the supermarket with the most.
 */
export function comboComparison(
  store: StorePage,
  category: CategoryPage,
  own: number,
  counts: SiteCounts,
): { nl: Comparison; en: Comparison } {
  const fmt = (x: number, locale: "nl" | "en") => count(x, locale);
  const others = STORE_PAGES.filter((s) => s !== store && isSupermarket(s))
    .map((s) => ({ name: s.name, n: counts.byStoreCategory.get(`${s.dbSlug}|${category.category}`) ?? 0 }))
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "nl"));
  const top = others[0];
  const name = store.name;
  if (!isSupermarket(store)) {
    return top
      ? {
          nl: { clause: `; bij de supermarkten heeft ${top.name} er de meeste (${fmt(top.n, "nl")}).`, sentence: `Bij de supermarkten heeft ${top.name} er de meeste (${fmt(top.n, "nl")}).` },
          en: { clause: `; among the supermarkets, ${top.name} has the most (${fmt(top.n, "en")}).`, sentence: `Among the supermarkets, ${top.name} has the most (${fmt(top.n, "en")}).` },
        }
      : {
          nl: { clause: "; geen supermarkt heeft ze deze week.", sentence: "Geen supermarkt heeft ze deze week." },
          en: { clause: "; no supermarket has them this week.", sentence: "No supermarket has them this week." },
        };
  }
  if (!top) {
    return {
      nl: { clause: ", als enige supermarkt.", sentence: `Geen andere supermarkt heeft ze deze week.` },
      en: { clause: ", the only supermarket with them.", sentence: "No other supermarket has them this week." },
    };
  }
  const above = others.filter((o) => o.n > own).length;
  if (above === 0) {
    const tied = others.filter((o) => o.n === own);
    if (tied.length > 0) {
      const withNl = tied.length === 1 ? tied[0].name : `${tied[0].name} en ${tied.length - 1} andere`;
      const withEn = tied.length === 1 ? tied[0].name : `${tied[0].name} and ${tied.length - 1} others`;
      return {
        nl: { clause: `, net als ${withNl} de meeste.`, sentence: `Net als ${withNl} heeft ${name} er de meeste.` },
        en: { clause: `, the most together with ${withEn}.`, sentence: `Together with ${withEn}, ${name} has the most.` },
      };
    }
    return {
      nl: {
        clause: `, de meeste van alle supermarkten, gevolgd door ${top.name} (${fmt(top.n, "nl")}).`,
        sentence: `${name} heeft er de meeste van alle supermarkten; ${top.name} volgt met ${fmt(top.n, "nl")}.`,
      },
      en: {
        clause: `, the most of all supermarkets, followed by ${top.name} (${fmt(top.n, "en")}).`,
        sentence: `${name} has the most of all supermarkets; ${top.name} follows with ${fmt(top.n, "en")}.`,
      },
    };
  }
  if (above === 1) {
    return {
      nl: { clause: `, na ${top.name} (${fmt(top.n, "nl")}) de meeste.`, sentence: `${name} heeft er na ${top.name} (${fmt(top.n, "nl")}) de meeste.` },
      en: { clause: `, the most after ${top.name} (${fmt(top.n, "en")}).`, sentence: `After ${top.name} (${fmt(top.n, "en")}), ${name} has the most.` },
    };
  }
  return {
    nl: { clause: `; ${top.name} heeft er de meeste (${fmt(top.n, "nl")}).`, sentence: `${top.name} heeft er de meeste (${fmt(top.n, "nl")}).` },
    en: { clause: `; ${top.name} has the most (${fmt(top.n, "en")}).`, sentence: `${top.name} has the most (${fmt(top.n, "en")}).` },
  };
}

/** "Er zijn deze week geen aanbiedingen": only what the data says, no guess about why. */
function emptyWeekIntro(scope: LandingScope, when: WeekWords): LandingIntro {
  const { store, category } = scope;
  const { week } = when;
  const noun = category?.noun ?? "";
  const catEn = category ? categoryLabel(category.category as Category, "en").toLowerCase() : "";

  let h1Nl: string;
  let h1En: string;
  let firstNl: string;
  let firstEn: string;
  if (store && category) {
    h1Nl = `${dealsPhrase(category)} bij ${store.name} ${when.inNl}`;
    h1En = `${capitalise(catEn)} deals at ${store.name} ${when.inEn}`;
    firstNl = `${store.name} heeft ${when.inNl} geen aanbiedingen voor ${noun} op check de bonus.`;
    firstEn = `${store.name} has no ${catEn} deals on check de bonus ${when.inEn}.`;
  } else if (store) {
    h1Nl = `${store.name} ${store.dealWord} ${when.nl}`;
    h1En = `${store.name} deals ${when.en}`;
    const what = store.dealWord === "bonus" ? "bonusaanbiedingen" : "aanbiedingen";
    firstNl = `${store.name} heeft ${when.inNl} geen ${what} op check de bonus.`;
    firstEn = `${store.name} has no deals on check de bonus ${when.inEn}.`;
  } else {
    h1Nl = `${dealsPhrase(category!)} ${when.inNl}`;
    h1En = `${capitalise(catEn)} deals ${when.inEn}`;
    firstNl = `${capitalise(when.inNl)} staan er bij geen enkele supermarkt aanbiedingen voor ${noun} op check de bonus.`;
    firstEn = `${capitalise(when.inEn)} check de bonus has no ${catEn} deals at any supermarket.`;
  }
  const sourceNl = `Check de bonus haalt de aanbiedingen ${SCRAPE_FREQUENCY.nl} op bij ${store ? store.name : "de supermarkten"}.`;
  const sourceEn = `Check de bonus collects the deals from ${store ? store.name : "the supermarkets"} ${SCRAPE_FREQUENCY.en}.`;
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
    // Supermarkets only: Gall & Gall is a drinks shop and kept apart (CLAUDE.md).
    const of = (s: StorePage) => counts.byStoreCategory.get(`${s.dbSlug}|${category.category}`) ?? 0;
    const ranked = STORE_PAGES.filter((s) => isSupermarket(s) && of(s) > 0).sort((a, b) => of(b) - of(a));
    const supTotal = ranked.reduce((a, s) => a + of(s), 0);
    if (isSupermarket(store)) {
      const catTotal = Math.max(supTotal, data.total);
      const rank = ranked.indexOf(store) + 1;
      nl.push(`In week ${week} heeft ${store.name} ${fmtNl(data.total)} van de ${fmtNl(catTotal)} aanbiedingen voor ${category.noun} bij alle supermarkten.`);
      en.push(`${store.name} has ${fmtEn(data.total)} of the ${fmtEn(catTotal)} ${catEn(category.category)} deals at all supermarkets in week ${week}.`);
      if (rank > 0 && ranked.length > 1) {
        nl.push(`Daarmee staat ${store.name} op plaats ${rank} van de ${ranked.length} supermarkten met aanbiedingen voor ${category.noun}.`);
        en.push(`That puts ${store.name} at number ${rank} of the ${ranked.length} supermarkets with ${catEn(category.category)} deals.`);
      }
    } else {
      nl.push(`In week ${week} heeft ${store.name} ${fmtNl(data.total)} aanbiedingen voor ${category.noun}.`);
      en.push(`${store.name} has ${fmtEn(data.total)} ${catEn(category.category)} deals in week ${week}.`);
      if (ranked.length > 0) {
        const k = ranked.length;
        nl.push(`Bij de supermarkten zijn het er samen ${fmtNl(supTotal)}, verdeeld over ${k} ${k === 1 ? "supermarkt" : "supermarkten"}.`);
        en.push(`The supermarkets have ${fmtEn(supTotal)} of them together, spread over ${k} ${k === 1 ? "supermarket" : "supermarkets"}.`);
      }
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
      nl.push(`Met ${fmtNl(data.total)} aanbiedingen heeft ${store.name} ${share}% van alle ${fmtNl(siteTotal)} aanbiedingen die deze week op check de bonus staan.`);
      en.push(`With ${fmtEn(data.total)} deals, ${store.name} has ${share}% of all ${fmtEn(siteTotal)} deals on check de bonus this week.`);
    }
  } else if (category) {
    // The supermarkets ranked; Gall & Gall, a drinks shop, apart (CLAUDE.md).
    const shop = (slug: string) => !!storeByDbSlug(slug)?.drinksShop;
    const [first, ...rest] = data.byStore.filter((s) => !shop(s.slug));
    const slugs = data.byStore.map((s) => s.slug);
    const leadNl = first ? `; ${first.name} heeft er ${fmtNl(first.count)}` : "";
    const leadEn = first ? `; ${first.name} has ${fmtEn(first.count)} of them` : "";
    nl.push(`In week ${week} zijn ${fmtNl(data.total)} aanbiedingen voor ${category.noun} actief bij ${storesLabel(slugs, "nl")}${leadNl}.`);
    en.push(`In week ${week}, ${fmtEn(data.total)} ${catEn(category.category)} deals are running at ${storesLabel(slugs, "en")}${leadEn}.`);
    const next = rest.slice(0, 2);
    if (next.length > 0) {
      nl.push(`Daarna volgen ${listNl(next.map((s) => `${s.name} (${fmtNl(s.count)})`))}.`);
      en.push(`${listEn(next.map((s) => `${s.name} (${fmtEn(s.count)})`))} come next.`);
    }
    for (const s of data.byStore.filter((x) => shop(x.slug))) {
      nl.push(`Drankwinkel ${s.name} heeft er ${fmtNl(s.count)}.`);
      en.push(`The drinks shop ${s.name} has ${fmtEn(s.count)}.`);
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
