// src/lib/seo.ts
// URL slugs + copy for the indexable landing pages (/aanbiedingen/<winkel> and
// /aanbiedingen/categorie/<categorie>). One source of truth so the pages, the
// sitemap, llms.txt and the MCP server's links all agree. DB-free.
import { Category } from "@prisma/client";
import { SITE_URL } from "@/lib/config";

// ---------------------------------------------------------------------------
// Supermarkets
// ---------------------------------------------------------------------------

export interface StorePage {
  /** Supermarket.slug in the database. */
  dbSlug: string;
  /** Path segment: /aanbiedingen/<urlSlug>. Spelled the way people search. */
  urlSlug: string;
  name: string;
  /** What the store calls its weekly deals ("bonus" at AH) — used in H1/title. */
  dealWord: string;
}

export const STORE_PAGES: StorePage[] = [
  { dbSlug: "ah", urlSlug: "albert-heijn", name: "Albert Heijn", dealWord: "bonus" },
  { dbSlug: "jumbo", urlSlug: "jumbo", name: "Jumbo", dealWord: "aanbiedingen" },
  { dbSlug: "lidl", urlSlug: "lidl", name: "Lidl", dealWord: "aanbiedingen" },
  { dbSlug: "aldi", urlSlug: "aldi", name: "Aldi", dealWord: "aanbiedingen" },
  { dbSlug: "dirk", urlSlug: "dirk", name: "Dirk", dealWord: "aanbiedingen" },
  { dbSlug: "plus", urlSlug: "plus", name: "PLUS", dealWord: "aanbiedingen" },
  { dbSlug: "hoogvliet", urlSlug: "hoogvliet", name: "Hoogvliet", dealWord: "aanbiedingen" },
  { dbSlug: "dekamarkt", urlSlug: "dekamarkt", name: "DekaMarkt", dealWord: "aanbiedingen" },
  { dbSlug: "gall", urlSlug: "gall-en-gall", name: "Gall & Gall", dealWord: "aanbiedingen" },
];

export const storeByUrlSlug = (s: string) => STORE_PAGES.find((p) => p.urlSlug === s);
export const storeByDbSlug = (s: string) => STORE_PAGES.find((p) => p.dbSlug === s);

export const storePath = (p: StorePage) => `/aanbiedingen/${p.urlSlug}`;

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export interface CategoryPage {
  category: Category;
  urlSlug: string;
  /** Lower-case noun for running text and titles ("vlees", "frisdrank"). */
  noun: string;
  /** Heading form ("Vlees", "Brood & banket"). */
  label: string;
}

// OVERIG (the uncategorised catch-all) has no page: it's not something anyone
// searches for and would only be a thin, mixed bag.
export const CATEGORY_PAGES: CategoryPage[] = [
  { category: Category.GROENTE, urlSlug: "groente", noun: "groente", label: "Groente" },
  { category: Category.FRUIT, urlSlug: "fruit", noun: "fruit", label: "Fruit" },
  { category: Category.VLEES, urlSlug: "vlees", noun: "vlees", label: "Vlees" },
  { category: Category.VIS, urlSlug: "vis", noun: "vis", label: "Vis" },
  { category: Category.VEGETARISCH, urlSlug: "vegetarisch", noun: "vegetarisch", label: "Vegetarisch" },
  { category: Category.ZUIVEL, urlSlug: "zuivel", noun: "zuivel", label: "Zuivel" },
  { category: Category.EIEREN, urlSlug: "eieren", noun: "eieren", label: "Eieren" },
  { category: Category.KAAS, urlSlug: "kaas", noun: "kaas", label: "Kaas" },
  { category: Category.BROOD_BANKET, urlSlug: "brood-banket", noun: "brood en banket", label: "Brood & banket" },
  { category: Category.KOFFIE, urlSlug: "koffie", noun: "koffie", label: "Koffie" },
  { category: Category.SODA, urlSlug: "frisdrank", noun: "frisdrank", label: "Frisdrank" },
  { category: Category.DRANKEN, urlSlug: "dranken", noun: "dranken", label: "Dranken" },
  { category: Category.ALCOHOL, urlSlug: "bier-wijn", noun: "bier, wijn en sterke drank", label: "Bier, wijn & alcohol" },
  { category: Category.PASTA_RIJST, urlSlug: "pasta-rijst", noun: "pasta en rijst", label: "Pasta & rijst" },
  { category: Category.SNACKS_SNOEP, urlSlug: "snacks-snoep", noun: "snacks en snoep", label: "Snacks & snoep" },
  { category: Category.DIEPVRIES, urlSlug: "diepvries", noun: "diepvries", label: "Diepvries" },
  { category: Category.ONTBIJT, urlSlug: "ontbijt", noun: "ontbijt en broodbeleg", label: "Ontbijt & beleg" },
  { category: Category.HOUDBAAR, urlSlug: "houdbaar", noun: "houdbare producten", label: "Houdbaar" },
  { category: Category.DROGISTERIJ, urlSlug: "drogisterij", noun: "drogisterij", label: "Drogisterij" },
  { category: Category.HUISHOUDEN, urlSlug: "huishouden", noun: "huishoudartikelen", label: "Huishouden" },
  { category: Category.BABY_KIND, urlSlug: "baby-kind", noun: "baby- en kinderproducten", label: "Baby & kind" },
  { category: Category.HUISDIER, urlSlug: "huisdier", noun: "dierenvoeding", label: "Huisdier" },
];

export const categoryByUrlSlug = (s: string) => CATEGORY_PAGES.find((p) => p.urlSlug === s);
export const categoryPageFor = (c: Category) => CATEGORY_PAGES.find((p) => p.category === c);

export const categoryPath = (p: CategoryPage) => `/aanbiedingen/categorie/${p.urlSlug}`;

export const absoluteUrl = (path: string) => `${SITE_URL}${path}`;

// ---------------------------------------------------------------------------
// Links into the interactive feed + text formatting
// ---------------------------------------------------------------------------

// The feed's `q` param is capped at 100 characters (offerFiltersSchema); a
// longer one makes the feed request fail. Cut at a word boundary — the site's
// ILIKE fallback still matches the product on the leading part of its name.
const MAX_Q = 100;

export function clampQuery(q: string): string {
  const t = q.trim();
  if (t.length <= MAX_Q) return t;
  const cut = t.slice(0, MAX_Q);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim();
}

/** The feed filtered to one store and/or category (relative URL). */
export function feedPath(f: { supermarket?: string; category?: Category; q?: string }): string {
  const sp = new URLSearchParams();
  if (f.q) sp.set("q", clampQuery(f.q));
  if (f.supermarket) sp.set("supermarkets", f.supermarket);
  if (f.category) sp.set("categories", f.category);
  const qs = sp.toString();
  return qs ? `/?${qs}` : "/";
}

/** Calendar day in Dutch time, YYYY-MM-DD. */
export const dayNL = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });

/**
 * The last valid day of an offer, YYYY-MM-DD in Dutch time. An end moment in the
 * first two hours of a day belongs to the day before: the AH scraper stores
 * "Sunday 23:59:59" in UTC (= 00:59 Monday in NL), and offers never really end
 * between midnight and 2 am.
 */
export const endDayNL = (d: Date) => dayNL(new Date(d.getTime() - 2 * 3600_000));

/** "2026-12-14" → "14 december". */
export function dayLabel(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("nl-NL", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Amsterdam",
  });
}

export const euroLabel = (n: number) =>
  new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n);

/** "Albert Heijn, Jumbo en Lidl". */
export function listLabel(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} en ${items[items.length - 1]}`;
}
