// src/lib/seo.ts
// URL slugs + copy for the indexable feed pages: /<winkel> (/albert-heijn),
// /<categorie> (/alcohol) and /<winkel>/<categorie> (/albert-heijn/alcohol).
// One source of truth so the pages, the feed's URL sync, the sitemap, llms.txt
// and the MCP server's links all agree. DB-free, so client code can use it too.
import { Category } from "@prisma/client";
import type { Metadata } from "next";
import { APP_NAME, DESCRIPTION_MAX, SITE_URL, TITLE_MAX, TITLE_SEPARATOR } from "@/lib/config";

// ---------------------------------------------------------------------------
// Meta title + description
// ---------------------------------------------------------------------------

/**
 * Every title ends in " | Check de bonus" (one pattern for all pages): the first
 * candidate that fits in TITLE_MAX characters with the brand, else the last
 * (shortest) one. Candidates go from most to least keyword-rich. Use the
 * result as `title: { absolute }` so the layout template doesn't add the brand
 * a second time.
 */
export function metaTitle(...candidates: string[]): string {
  const branded = (c: string) => `${c}${TITLE_SEPARATOR}${APP_NAME}`;
  const fit = candidates.find((c) => branded(c).length <= TITLE_MAX);
  return branded(fit ?? candidates[candidates.length - 1]);
}

/**
 * Open Graph for a page: its own og:url, and the site name and locale the
 * layout's Open Graph would otherwise lose (a page's openGraph replaces the
 * layout's whole). og:image: `imagePath`, the page's own opengraph-image route
 * (store and category pages), else the site's (src/app/opengraph-image.tsx).
 * The site's image carries ?v=7 (v=2 since its redesign, v=3 with the type and
 * secure_url tags, v=4 to v=6 laid out for WhatsApp's square crop, v=7 since
 * WhatsApp gets its own square version), so apps that cache share images by
 * URL (Discord, WhatsApp, LinkedIn) fetch it again. og:image:type and
 * og:image:secure_url are there for WhatsApp; secure_url must be absolute,
 * because Next resolves only `url` against metadataBase.
 */
export function openGraphFor(o: {
  title: string;
  description: string;
  path: string;
  imagePath?: string;
}): Metadata["openGraph"] {
  const image = o.imagePath ?? "/opengraph-image?v=7";
  return {
    title: o.title,
    description: o.description,
    url: o.path,
    siteName: APP_NAME,
    type: "website",
    locale: "nl_NL",
    images: [{ url: image, secureUrl: `${SITE_URL}${image}`, type: "image/png", width: 1200, height: 630, alt: o.title }],
  };
}

/**
 * Sentences joined up to DESCRIPTION_MAX characters. The first part is always
 * kept (it carries the keyword). A later part may be an array of alternatives,
 * longest first: the first one that still fits is used, and a part with no
 * alternative that fits is left out.
 */
export function metaDescription(first: string, ...rest: Array<string | string[]>): string {
  let out = first;
  for (const part of rest) {
    const options = Array.isArray(part) ? part : [part];
    const fit = options.find((o) => o && `${out} ${o}`.length <= DESCRIPTION_MAX);
    if (fit) out = `${out} ${fit}`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Supermarkets
// ---------------------------------------------------------------------------

export interface StorePage {
  /** Supermarket.slug in the database. */
  dbSlug: string;
  /** Path segment: /<urlSlug>. Spelled the way people search. */
  urlSlug: string;
  name: string;
  /** What the store calls its weekly deals ("bonus" at AH), used in the H1. */
  dealWord: string;
  /** The phrase people search for this store's deals, when it isn't "<name> aanbiedingen". */
  searchPhrase?: string;
  /**
   * When the store puts next week's deals online, only where the store itself
   * says so. Albert Heijn: "vrijdagmiddag rond 13.00 uur"
   * (ah.nl/klantenservice/ah-bonus/bonusfolder). Dirk: "elke vrijdag om 18:00"
   * (dirk.nl/folder/volgende-week). Hoogvliet: "vanaf zaterdag", no time
   * (hoogvliet.nl/klantenservice/veelgestelde-vragen-bladerfolder). Without it
   * the pages name no day or time. On 10 December 2026 the own sites of Jumbo,
   * Lidl, Aldi, PLUS, DekaMarkt and Gall & Gall named no moment; add one here,
   * with its source, if they start to.
   */
  nextWeekOnline?: { nl: string; en: string };
  /** The store's own offers page, where the scraper reads them: the page's source line. */
  offersUrl: string;
  /**
   * The categories the store sells, when that isn't every category. A store ×
   * category page outside this list can't exist: a 404, not in the sitemap and
   * never linked (storeSells). Absent: every category.
   */
  categories?: readonly Category[];
  /**
   * A drinks shop, not a supermarket (Gall & Gall). Kept apart whenever the
   * pages compare supermarkets (CLAUDE.md): not ranked among them, not counted
   * as one of "de supermarkten".
   */
  drinksShop?: boolean;
}

/** "https://www.ah.nl/bonus" → "ah.nl/bonus". */
export const urlLabel = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

export const STORE_PAGES: StorePage[] = [
  {
    dbSlug: "ah",
    urlSlug: "albert-heijn",
    name: "Albert Heijn",
    dealWord: "bonus",
    searchPhrase: "AH bonus",
    nextWeekOnline: { nl: "vrijdagmiddag rond 13.00 uur", en: "Friday afternoon, around 1 pm" },
    // The scraper reads AH's app API, the data behind this page.
    offersUrl: "https://www.ah.nl/bonus",
  },
  // offersUrl: the pages src/scrapers/sources/* read (Lidl's weekly page has a
  // new address every week; the scraper finds it from the home page).
  { dbSlug: "jumbo", urlSlug: "jumbo", name: "Jumbo", dealWord: "aanbiedingen", offersUrl: "https://www.jumbo.com/aanbiedingen/nu" },
  { dbSlug: "lidl", urlSlug: "lidl", name: "Lidl", dealWord: "aanbiedingen", offersUrl: "https://www.lidl.nl" },
  { dbSlug: "aldi", urlSlug: "aldi", name: "Aldi", dealWord: "aanbiedingen", offersUrl: "https://www.aldi.nl/aanbiedingen.html" },
  {
    dbSlug: "dirk",
    urlSlug: "dirk",
    name: "Dirk",
    dealWord: "aanbiedingen",
    nextWeekOnline: { nl: "vrijdag om 18.00 uur", en: "Friday at 6 pm" },
    offersUrl: "https://www.dirk.nl/aanbiedingen",
  },
  { dbSlug: "plus", urlSlug: "plus", name: "PLUS", dealWord: "aanbiedingen", offersUrl: "https://www.plus.nl/aanbiedingen" },
  {
    dbSlug: "hoogvliet",
    urlSlug: "hoogvliet",
    name: "Hoogvliet",
    dealWord: "aanbiedingen",
    nextWeekOnline: { nl: "zaterdag", en: "Saturday" },
    offersUrl: "https://hoogvliet.nl/aanbiedingen",
  },
  { dbSlug: "dekamarkt", urlSlug: "dekamarkt", name: "DekaMarkt", dealWord: "aanbiedingen", offersUrl: "https://www.dekamarkt.nl/aanbiedingen" },
  {
    dbSlug: "gall",
    urlSlug: "gall-en-gall",
    name: "Gall & Gall",
    dealWord: "aanbiedingen",
    offersUrl: "https://www.gall.nl/acties",
    // A drinks shop, so /gall-en-gall/huisdier and the like are 404s. On 10
    // December 2026 its offers were in frisdrank (9), alcohol (263) and
    // alcoholvrij (15). "dranken" (juice, water, tea) stays allowed: with no
    // offers the page is noindex and unlinked, and an offer the categoriser
    // puts there never lands on a 404.
    categories: [Category.SODA, Category.DRANKEN, Category.ALCOHOL, Category.ALCOHOLVRIJ],
    drinksShop: true,
  },
];

/** The eight supermarkets, without Gall & Gall (StorePage.drinksShop). */
export const isSupermarket = (s: StorePage) => !s.drinksShop;

export const storeByUrlSlug = (s: string) => STORE_PAGES.find((p) => p.urlSlug === s);
export const storeByDbSlug = (s: string) => STORE_PAGES.find((p) => p.dbSlug === s);

/** Whether the store sells the category, so /<winkel>/<categorie> can exist. */
export const storeSells = (s: StorePage, c: Category) => !s.categories || s.categories.includes(c);

export const storePath = (p: StorePage) => `/${p.urlSlug}`;
/** A store's offers for next week: /albert-heijn/volgende-week. */
export const storeNextWeekPath = (p: StorePage) => `${storePath(p)}/volgende-week`;
/** Every store's offers for next week. */
export const NEXT_WEEK_PATH = "/volgende-week";

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export interface CategoryPage {
  category: Category;
  urlSlug: string;
  /** Lower-case noun for running text and titles ("vlees", "frisdrank"). */
  noun: string;
  /** Label form, for chips and breadcrumbs ("Vlees", "Brood & banket"). */
  label: string;
  /**
   * The deals as a heading phrase, where "<label> aanbiedingen" isn't proper
   * Dutch ("Vegetarisch aanbiedingen", "Baby & kind aanbiedingen"). Read it
   * through dealsPhrase().
   */
  deals?: string;
}

/** "Vlees aanbiedingen", "Vegetarische aanbiedingen", "Aanbiedingen voor baby en kind". */
export const dealsPhrase = (c: CategoryPage) => c.deals ?? `${c.label} aanbiedingen`;

/** The noun with a capital, to start a heading or sentence ("Vegetarische producten"). */
export const nounTitle = (c: CategoryPage) => c.noun.charAt(0).toUpperCase() + c.noun.slice(1);

// OVERIG (the uncategorised catch-all) has no page: it's not something anyone
// searches for and would only be a thin, mixed bag.
export const CATEGORY_PAGES: CategoryPage[] = [
  { category: Category.GROENTE, urlSlug: "groente", noun: "groente", label: "Groente" },
  { category: Category.FRUIT, urlSlug: "fruit", noun: "fruit", label: "Fruit" },
  { category: Category.VLEES, urlSlug: "vlees", noun: "vlees", label: "Vlees" },
  { category: Category.VIS, urlSlug: "vis", noun: "vis", label: "Vis" },
  { category: Category.VEGETARISCH, urlSlug: "vegetarisch", noun: "vegetarische producten", label: "Vegetarisch", deals: "Vegetarische aanbiedingen" },
  { category: Category.ZUIVEL, urlSlug: "zuivel", noun: "zuivel", label: "Zuivel" },
  { category: Category.EIEREN, urlSlug: "eieren", noun: "eieren", label: "Eieren" },
  { category: Category.KAAS, urlSlug: "kaas", noun: "kaas", label: "Kaas" },
  { category: Category.BROOD_BANKET, urlSlug: "brood-banket", noun: "brood en banket", label: "Brood & banket", deals: "Aanbiedingen voor brood en banket" },
  { category: Category.KOFFIE, urlSlug: "koffie", noun: "koffie", label: "Koffie" },
  { category: Category.SODA, urlSlug: "frisdrank", noun: "frisdrank", label: "Frisdrank" },
  { category: Category.DRANKEN, urlSlug: "dranken", noun: "dranken", label: "Dranken" },
  { category: Category.ALCOHOL, urlSlug: "alcohol", noun: "bier, wijn en sterke drank", label: "Alcohol" },
  { category: Category.ALCOHOLVRIJ, urlSlug: "alcoholvrij", noun: "alcoholvrije dranken", label: "Alcoholvrij", deals: "Alcoholvrije aanbiedingen" },
  { category: Category.PASTA_RIJST, urlSlug: "pasta-rijst", noun: "pasta en rijst", label: "Pasta & rijst", deals: "Aanbiedingen voor pasta en rijst" },
  { category: Category.MAALTIJDEN, urlSlug: "maaltijden-salades", noun: "maaltijden en salades", label: "Maaltijden & salades", deals: "Aanbiedingen voor maaltijden en salades" },
  { category: Category.SNACKS_SNOEP, urlSlug: "snacks-snoep", noun: "snacks en snoep", label: "Snacks & snoep", deals: "Aanbiedingen voor snacks en snoep" },
  { category: Category.DIEPVRIES, urlSlug: "diepvries", noun: "diepvries", label: "Diepvries" },
  { category: Category.ONTBIJT, urlSlug: "ontbijt", noun: "ontbijt en broodbeleg", label: "Ontbijt" },
  { category: Category.HOUDBAAR, urlSlug: "houdbaar", noun: "houdbare producten", label: "Houdbaar", deals: "Aanbiedingen voor houdbare producten" },
  { category: Category.DROGISTERIJ, urlSlug: "drogisterij", noun: "drogisterij", label: "Drogisterij" },
  { category: Category.HUISHOUDEN, urlSlug: "huishouden", noun: "huishoudartikelen", label: "Huishouden", deals: "Aanbiedingen voor het huishouden" },
  { category: Category.BABY_KIND, urlSlug: "baby-kind", noun: "baby- en kinderproducten", label: "Baby & kind", deals: "Aanbiedingen voor baby en kind" },
  { category: Category.HUISDIER, urlSlug: "huisdier", noun: "dierenvoeding", label: "Huisdier", deals: "Aanbiedingen voor huisdieren" },
];

export const categoryByUrlSlug = (s: string) => CATEGORY_PAGES.find((p) => p.urlSlug === s);
export const categoryPageFor = (c: Category) => CATEGORY_PAGES.find((p) => p.category === c);

export const categoryPath = (p: CategoryPage) => `/${p.urlSlug}`;

/** One store's deals in one category: /albert-heijn/alcohol. */
export const storeCategoryPath = (s: StorePage, c: CategoryPage) => `/${s.urlSlug}/${c.urlSlug}`;

/**
 * The clean path for a feed filter (store slugs as in the database, Category
 * values): "/" for no filter, /<winkel>, /<categorie> or /<winkel>/<categorie>
 * for at most one of each. Null when the filter has no page of its own (several
 * stores or categories, or OVERIG): the feed then uses query parameters.
 */
export function filterPath(
  supermarkets: readonly string[],
  categories: readonly string[],
  /** "upcoming" with one store and no category: /albert-heijn/volgende-week; with neither: /volgende-week. */
  timeframe?: "current" | "upcoming",
): string | null {
  if (supermarkets.length > 1 || categories.length > 1) return null;
  const store = supermarkets[0] ? storeByDbSlug(supermarkets[0]) : undefined;
  const category = categories[0] ? CATEGORY_PAGES.find((p) => p.category === categories[0]) : undefined;
  if ((supermarkets[0] && !store) || (categories[0] && !category)) return null;
  // A combination the store doesn't sell has no page (it's a 404).
  if (store && category) return storeSells(store, category.category) ? storeCategoryPath(store, category) : null;
  if (store) return timeframe === "upcoming" ? storeNextWeekPath(store) : storePath(store);
  if (category) return categoryPath(category);
  return timeframe === "upcoming" ? NEXT_WEEK_PATH : "/";
}

export const absoluteUrl = (path: string) => `${SITE_URL}${path}`;

// ---------------------------------------------------------------------------
// Links into the interactive feed + text formatting
// ---------------------------------------------------------------------------

// The feed's `q` param is capped at 100 characters (offerFiltersSchema); a
// longer one makes the feed request fail. Cut at a word boundary — the site's
// search matches whole words, so the leading words of a name still find it.
const MAX_Q = 100;

export function clampQuery(q: string): string {
  const t = q.trim();
  if (t.length <= MAX_Q) return t;
  const cut = t.slice(0, MAX_Q);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim();
}

/**
 * The feed filtered to one store and/or category (relative URL): the clean path
 * for the filter, plus the search term as ?q=.
 */
export function feedPath(f: { supermarket?: string; category?: Category; q?: string }): string {
  const path = filterPath(f.supermarket ? [f.supermarket] : [], f.category ? [f.category] : []);
  const sp = new URLSearchParams();
  if (f.q) sp.set("q", clampQuery(f.q));
  if (path == null) {
    if (f.supermarket) sp.set("supermarkets", f.supermarket);
    if (f.category) sp.set("categories", f.category);
  }
  const qs = sp.toString();
  return `${path ?? "/"}${qs ? `?${qs}` : ""}`;
}

/** Calendar day in Dutch time, YYYY-MM-DD. */
export const dayNL = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });

/**
 * The last valid day of an offer, YYYY-MM-DD in Dutch time. An end moment in the
 * first two hours of a day belongs to the day before: the AH scraper stores
 * "Sunday 23:59:59" in UTC (= 00:59 Monday in NL), and offers never really end
 * between midnight and 2 am.
 */
export const endDayNL = (d: Date) => dayNL(lastValidMoment(d));

/** An offer's end moment moved into its last valid day (see endDayNL), for display. */
export const lastValidMoment = (d: Date) => new Date(d.getTime() - 2 * 3600_000);

/** "2026-12-14" → "14 december". */
export function dayLabel(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("nl-NL", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Amsterdam",
  });
}

/** ISO week number of a YYYY-MM-DD day ("2026-12-07" → 50). */
export function isoWeek(ymd: string): number {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3); // that week's Thursday
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  jan4.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + 3); // week 1's Thursday
  return 1 + Math.round((d.getTime() - jan4.getTime()) / (7 * 86_400_000));
}

/** The Monday and Sunday of the ISO week a YYYY-MM-DD day is in ("2026-12-17" → 14 and 20 December). */
export function isoWeekDays(ymd: string): { from: string; until: string } {
  const d = new Date(`${ymd}T12:00:00Z`);
  const monday = d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: day(monday), until: day(monday + 6 * 86_400_000) };
}

/**
 * The validity window most of these offers share (YYYY-MM-DD, Dutch time): the
 * most common start-and-end pair. Start and end are counted together, never
 * apart: a separate most-common start and end can come from different offers
 * and give a window no offer has ("30 november t/m 20 december": Gall & Gall's
 * start with the supermarkets' end). Ties go to the window seen first.
 */
export function usualWindow(windows: Array<{ validFrom: Date; validUntil: Date }>): { from: string; until: string } | null {
  const counts = new Map<string, number>();
  for (const w of windows) {
    const key = `${dayNL(w.validFrom)}|${endDayNL(w.validUntil)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: string | null = null;
  let n = 0;
  for (const [k, c] of counts) if (c > n) [best, n] = [k, c];
  if (!best) return null;
  const [from, until] = best.split("|");
  return { from, until };
}

/**
 * A run of days: "7 t/m 13 december 2026", "30 november t/m 6 december 2026"
 * (English: "7–13 December 2026", "30 November – 6 December 2026").
 */
export function dayRangeLabel(from: string, until: string, locale: "nl" | "en" = "nl"): string {
  const a = new Date(`${from}T12:00:00Z`);
  const b = new Date(`${until}T12:00:00Z`);
  const month = (d: Date) => d.toLocaleDateString(locale === "en" ? "en-GB" : "nl-NL", { month: "long", timeZone: "UTC" });
  const to = locale === "en" ? " – " : " t/m ";
  const [da, ma, ya] = [a.getUTCDate(), month(a), a.getUTCFullYear()];
  const [db, mb, yb] = [b.getUTCDate(), month(b), b.getUTCFullYear()];
  if (ya !== yb) return `${da} ${ma} ${ya}${to}${db} ${mb} ${yb}`;
  if (ma !== mb) return `${da} ${ma}${to}${db} ${mb} ${yb}`;
  return `${da}${locale === "en" ? "–" : " t/m "}${db} ${mb} ${yb}`;
}

/** ISO moment → "9 december 2026, 14:35" (Dutch time; English month names for "en"). */
export function dateTimeLabel(iso: string, locale: "nl" | "en" = "nl"): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString(locale === "en" ? "en-GB" : "nl-NL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Amsterdam",
  });
  const time = d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });
  return `${date}, ${time}`;
}

export const euroLabel = (n: number) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n);

/** "Albert Heijn, Jumbo en Lidl". */
export function listLabel(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} en ${items[items.length - 1]}`;
}
