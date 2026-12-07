// src/lib/mcp/format.ts
// Pure helpers for the MCP server (src/app/mcp/route.ts): the input vocabularies
// (store slugs + the names people actually type, category keys, promo types),
// bonusfinder.nu deep links, and money/date formatting. No database, no clock
// unless passed in — unit-tested in format.test.ts like timeframe.ts.
import { Category } from "@prisma/client";
import { SITE_URL } from "@/lib/config";
import { clampQuery, filterPath } from "@/lib/seo";
import type { Timeframe } from "@/lib/validation/filters";

// ---------------------------------------------------------------------------
// Supermarkets
// ---------------------------------------------------------------------------

/** Slugs of the stores the nightly scrape fills (Supermarket.slug). Vomar is off. */
export const SUPERMARKET_SLUGS = [
  "ah",
  "jumbo",
  "lidl",
  "aldi",
  "dirk",
  "hoogvliet",
  "dekamarkt",
  "gall",
  "plus",
] as const;
export type SupermarketSlug = (typeof SUPERMARKET_SLUGS)[number];

// Names people (and models) write instead of the slug, keyed by the input with
// everything but letters/digits stripped. "Albert Heijn", "AH", "Gall & Gall",
// "Deka" and "Dirk van den Broek" all land on the right slug.
const SUPERMARKET_ALIASES: Record<string, SupermarketSlug> = {
  ah: "ah",
  albertheijn: "ah",
  appie: "ah",
  jumbo: "jumbo",
  lidl: "lidl",
  aldi: "aldi",
  dirk: "dirk",
  dirkvandenbroek: "dirk",
  hoogvliet: "hoogvliet",
  deka: "dekamarkt",
  dekamarkt: "dekamarkt",
  gall: "gall",
  gallgall: "gall",
  gallengall: "gall",
  plus: "plus",
};

/**
 * Map free-form store input to a slug. Unknown input is returned unchanged so
 * the enum validation after it rejects it with the list of valid values.
 */
export function normalizeSupermarket(input: unknown): unknown {
  if (typeof input !== "string") return input;
  const key = input.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SUPERMARKET_ALIASES[key] ?? input;
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

// The category keys the tools accept: the Dutch shopper word, not the enum name
// ("frisdrank", not SODA). Typed as Record<Category, …> so a new enum value
// fails the build until it gets a key here.
const CATEGORY_KEYS: Record<Category, string> = {
  GROENTE: "groente",
  FRUIT: "fruit",
  VLEES: "vlees",
  VIS: "vis",
  VEGETARISCH: "vegetarisch",
  ZUIVEL: "zuivel",
  EIEREN: "eieren",
  KAAS: "kaas",
  BROOD_BANKET: "brood_banket",
  DRANKEN: "dranken",
  ALCOHOL: "alcohol",
  SODA: "frisdrank",
  KOFFIE: "koffie",
  PASTA_RIJST: "pasta_rijst",
  SNACKS_SNOEP: "snacks_snoep",
  DIEPVRIES: "diepvries",
  HOUDBAAR: "houdbaar",
  ONTBIJT: "ontbijt",
  DROGISTERIJ: "drogisterij",
  HUISHOUDEN: "huishouden",
  BABY_KIND: "baby_kind",
  HUISDIER: "huisdier",
  OVERIG: "overig",
};

export const CATEGORY_INPUTS = Object.values(CATEGORY_KEYS) as [string, ...string[]];

const CATEGORY_BY_KEY = new Map(
  (Object.entries(CATEGORY_KEYS) as Array<[Category, string]>).map(([c, k]) => [k, c]),
);

/** Tool category key ("frisdrank") → Category enum (SODA). */
export function categoryFromInput(key: string): Category | undefined {
  return CATEGORY_BY_KEY.get(key);
}

/** Category enum → the key the tools use, for output. */
export function categoryKey(category: Category): string {
  return CATEGORY_KEYS[category];
}

// ---------------------------------------------------------------------------
// Promo types ("1+1 gratis", "2e halve prijs", ...)
// ---------------------------------------------------------------------------

// Offer.offerText is the store's raw label and is spelled every which way
// ("1+1 GRATIS", "1 + 1 Gratis", "2E HALVE PRIJS", "2 VOOR 3.99"). Each pattern
// is a Postgres regex matched against lower(offerText) with all whitespace
// removed, so spacing and case don't matter.
export const PROMO_PATTERNS = {
  "1+1 gratis": "1\\+1gratis",
  "2+1 gratis": "2\\+1gratis",
  "2e halve prijs": "(2e|tweede)halveprijs",
  "x voor y": "^[0-9]+voor",
  "% korting": "[0-9]+%korting",
} as const;
export type PromoType = keyof typeof PROMO_PATTERNS;
export const PROMO_TYPES = Object.keys(PROMO_PATTERNS) as [PromoType, ...PromoType[]];

/** Squash an offer label the same way the SQL side does, for tests and reuse. */
export function squashOfferText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "");
}

// ---------------------------------------------------------------------------
// Week ↔ timeframe
// ---------------------------------------------------------------------------

export type Week = "deze" | "volgende";

export const timeframeForWeek = (week: Week): Timeframe =>
  week === "volgende" ? "upcoming" : "current";

// ---------------------------------------------------------------------------
// bonusfinder.nu links
// ---------------------------------------------------------------------------

export { clampQuery };

export interface FeedLinkParams {
  q?: string;
  supermarket?: string;
  category?: Category;
  timeframe?: Timeframe;
}

/**
 * A bonusfinder.nu feed URL with the given filters, in the same params the
 * offers feed reads on load (offers-feed.tsx): q, supermarkets, categories,
 * timeframe. UTM tags let GA4 attribute visits that come from an AI assistant.
 */
export function feedLink({ q, supermarket, category, timeframe }: FeedLinkParams): string {
  // The clean page for the filter (/albert-heijn, /alcohol, /albert-heijn/alcohol);
  // a filter without one (OVERIG) goes on "/" as query parameters.
  const path = filterPath(supermarket ? [supermarket] : [], category ? [category] : []);
  const sp = new URLSearchParams();
  if (q) sp.set("q", clampQuery(q));
  if (path == null) {
    if (supermarket) sp.set("supermarkets", supermarket);
    if (category) sp.set("categories", category);
  }
  if (timeframe === "upcoming") sp.set("timeframe", "upcoming");
  return `${SITE_URL}${path ?? "/"}?${sp.toString()}${sp.size ? "&" : ""}${UTM}`;
}

/**
 * Link to one offer: the feed filtered to that product name at that store, in
 * the week it runs. The site has no per-offer page, so this is the narrowest
 * view that shows exactly this deal.
 */
export function offerLink(
  offer: { productName: string; supermarketSlug: string; validFrom: Date },
  now: Date,
): string {
  return feedLink({
    q: offer.productName,
    supermarket: offer.supermarketSlug,
    timeframe: offer.validFrom > now ? "upcoming" : "current",
  });
}

const UTM = "utm_source=mcp&utm_medium=assistant";

/**
 * The page for a listing: the store/category page (/albert-heijn,
 * /albert-heijn/alcohol) with the search term and week as query parameters.
 */
export const listingLink = (p: FeedLinkParams): string => feedLink(p);

// ---------------------------------------------------------------------------
// Scraped text
// ---------------------------------------------------------------------------

// Control characters, zero-width and bidi-override characters: invisible in a
// store's label but readable by a model, so they're the obvious carrier for text
// smuggled into a product name. Nothing a real product name needs.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

/** Maximum length of any scraped string passed to the assistant. */
export const MAX_TEXT = 200;

/**
 * Product names, brands and promo labels come from store websites. Before they
 * reach the assistant: invisible characters out, whitespace collapsed, length
 * capped. Returns null for null/empty input.
 */
export function cleanText(s: string | null | undefined, max = MAX_TEXT): string | null {
  if (s == null) return null;
  const t = s.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// ---------------------------------------------------------------------------
// Prices
// ---------------------------------------------------------------------------

/** "25% korting" / "25% KORTING" → 25. Only reads what the label says. */
export function discountFromText(text: string | null): number | null {
  const m = text?.match(/(\d{1,2})\s*%\s*korting/i);
  return m ? Number(m[1]) : null;
}

const eur = (n: number) => `€${n.toFixed(2).replace(".", ",")}`;

/**
 * A one-line, honest description of the price, for every offer — including the
 * ones where the store publishes no single price (AH/Jumbo "1+1 gratis" or
 * "25% korting" on a whole range). Never invents a number: multi-buy prices are
 * shown as published because stores differ in whether that is the price of one
 * item or already the per-item deal price.
 */
export function priceNote(o: {
  salePrice: number | null;
  originalPrice: number | null;
  discountPercent: number | null;
  offerText: string | null;
}): string {
  const action = o.offerText?.trim();
  if (o.salePrice != null) {
    if (o.originalPrice != null && o.originalPrice > o.salePrice) {
      const pct = o.discountPercent != null ? ` (${o.discountPercent}% korting)` : "";
      return `${eur(o.salePrice)} in plaats van ${eur(o.originalPrice)}${pct}`;
    }
    return action ? `${eur(o.salePrice)}, actie: ${action}` : eur(o.salePrice);
  }
  return action
    ? `Actie: ${action}. De winkel publiceert hiervoor geen vaste actieprijs; de korting geldt op de normale schapprijs.`
    : "De winkel publiceert hiervoor geen vaste actieprijs.";
}

// ---------------------------------------------------------------------------
// Money + dates
// ---------------------------------------------------------------------------

/** Prisma Decimal | number | null → euros rounded to cents, or null. */
export function euros(value: { toString(): string } | number | null | undefined): number | null {
  if (value == null) return null;
  const n = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** Calendar date in Dutch time, YYYY-MM-DD (offers end at local midnight). */
export function isoDateNL(d: Date): string {
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
}

// ---------------------------------------------------------------------------
// Shopping list
// ---------------------------------------------------------------------------

export interface StoreTotal {
  supermarkt: string;
  totaal: number;
  covered: number;
  total: number;
}

/**
 * The verdict for "where is this list cheapest", from stores already ranked by
 * coverage, then total. A store only counts as cheapest when it has every item:
 * if none does, each store's total covers different products, so the lowest
 * total says nothing (one cheap cheese would "beat" a store with the milk). Then
 * there is no winner, only the stores that have the most items.
 */
export function cheapestStoreVerdict(ranked: StoreTotal[]) {
  const best = ranked[0];
  if (!best) return { goedkoopste_supermarkt: null };
  const found = (s: StoreTotal) => `${s.covered} van ${s.total}`;
  if (best.covered === best.total) {
    return {
      goedkoopste_supermarkt: { supermarkt: best.supermarkt, totaal: best.totaal, items_gevonden: found(best) },
    };
  }
  return {
    goedkoopste_supermarkt: null,
    meeste_items: {
      items_gevonden: found(best),
      supermarkten: ranked.filter((s) => s.covered === best.covered).map((s) => s.supermarkt),
    },
    geen_complete_winkel:
      "Geen supermarkt heeft alle items in de aanbieding, dus de totalen per winkel gaan over " +
      "verschillende producten en wijzen geen goedkoopste winkel aan. Gebruik goedkoopste_combinatie " +
      "of vergelijk per_supermarkt op items_gevonden. / No store has every item on offer, so the " +
      "per-store totals cover different products and don't pick a cheapest store.",
  };
}

/** "1.5 l" from contentAmount/contentUnit, or null when either is missing. */
export function contentLabel(
  amount: { toString(): string } | null,
  unit: string | null,
): string | null {
  if (amount == null || !unit) return null;
  return `${Number(amount.toString())} ${unit}`;
}
