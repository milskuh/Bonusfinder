// src/scrapers/sources/hoogvliet.ts
// Scraper for Hoogvliet, driven by the offers overview page on hoogvliet.nl.
//
// Hoogvliet moved from hoogvliet.com (Intershop + a Publitas folder) to a Next.js
// site on hoogvliet.nl in autumn 2026; the old product pages now redirect there
// and no longer carry the `.promotionProductTile` markup we used to parse. The
// new /aanbiedingen page server-renders its full promotion list into
// `__NEXT_DATA__` → props.pageProps.promotionPeriods: one entry per promo week,
// each with section groups ("Kaas, vleeswaren, tapas", …) holding the deals with
// prices, labels, pack descriptions and validity. One request yields every deal
// (folder + webshop), so we no longer walk the folder or fetch product pages.
//
// Hoogvliet publishes NEXT week's period a few days before the current one ends
// (its promo week runs Wed–Tue; see `visibleFrom`). Until then that period is
// present but empty. We read every period, so "next week" deals show up as soon as
// Hoogvliet fills them in, and drop anything already past its validity. See
// offer-plan.ts / persist.ts for how the two weeks coexist in the DB.
//
// robots.txt: /aanbiedingen is allowed; we never hit the Disallowed /INTERSHOP/
// paths. Plain HTTP is enough (no bot challenge); a realistic desktop user-agent.
import { Category } from "@prisma/client";
import { categorize } from "../categorize";
import { normalizePrice } from "../normalize";
import type { ScrapedOffer, Scraper } from "../types";

const ORIGIN = "https://hoogvliet.nl";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

// --- Polite HTTP ------------------------------------------------------------

async function httpText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "nl-NL,nl;q=0.9" },
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.text();
}

// --- Source shapes (only the fields we read) --------------------------------

type HvItem = {
  sku?: string;
  name?: string;
  display_name?: string;
  brand?: { value?: string } | null;
  thumbnail?: { url?: string } | null;
  discount_label?: string | null;
  discount_label_bottom?: number | string | null;
  meta_original_price?: { value?: string } | null;
  meta_promotion_price?: { value?: string } | null;
  price_range?: {
    minimum_price?: {
      regular_price?: { value?: number };
      final_price?: { value?: number };
    };
  } | null;
  promotion_meta_data?: {
    valid_from?: string;
    valid_to?: string;
    promotie_beschrijving?: string;
    actietype?: string;
  } | null;
  categories?: { name?: string }[] | null;
};

export type HvPeriod = {
  weekNr?: string;
  validFrom?: string;
  validTo?: string;
  groups?: { slug?: string; name?: string; items?: HvItem[] }[];
};

// --- Pure parsing helpers (exported for testing) ---------------------------

/** Extract euro amounts from a price blob, e.g. "4.50 - 5.69" → [4.5, 5.69]. */
export function priceNumbers(text: string | number | null | undefined): number[] {
  if (text == null) return [];
  if (typeof text === "number") return Number.isFinite(text) && text > 0 ? [text] : [];
  const compact = text.replace(/\s+/g, "");
  const matches = compact.match(/\d+[.,]\d{2}/g) ?? [];
  return matches.map((m) => parseFloat(m.replace(",", "."))).filter((n) => n > 0);
}

/** Parse a pack size out of the description, normalised to kg / l / stuk. */
export function parseContent(description: string | null): {
  contentAmount: number | null;
  contentUnit: string | null;
} {
  if (!description) return { contentAmount: null, contentUnit: null };
  const m = description
    .toLowerCase()
    .match(/(\d+(?:[.,]\d+)?)\s*(?:-\s*\d+(?:[.,]\d+)?\s*)?(kilogram|kilo|kg|gram|gr|g|liter|litre|ml|cl|l|stuks|stuk)\b/);
  if (!m) return { contentAmount: null, contentUnit: null };
  const value = parseFloat(m[1].replace(",", "."));
  switch (m[2]) {
    case "kilogram": case "kilo": case "kg": return { contentAmount: value, contentUnit: "kg" };
    case "gram": case "gr": case "g": return { contentAmount: value / 1000, contentUnit: "kg" };
    case "liter": case "litre": case "l": return { contentAmount: value, contentUnit: "l" };
    case "ml": return { contentAmount: value / 1000, contentUnit: "l" };
    case "cl": return { contentAmount: value / 100, contentUnit: "l" };
    case "stuks": case "stuk": return { contentAmount: value, contentUnit: "stuk" };
    default: return { contentAmount: null, contentUnit: null };
  }
}

/**
 * Parse a Hoogvliet timestamp. Item-level dates are naive local times
 * ("2026-11-04 00:00:00.000"); period-level ones are sometimes UTC
 * ("2026-11-10T23:00:00.000000Z", "… +00"). Naive values are read as local time.
 */
export function parseHvDate(s: string | null | undefined): Date | null {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const [y, mo, d, h, mi, sec] = m.slice(1).map((v) => Number(v ?? 0));
  return /(?:Z|[+-]00(?::?00)?)$/i.test(s!.trim())
    ? new Date(Date.UTC(y, mo - 1, d, h, mi, sec))
    : new Date(y, mo - 1, d, h, mi, sec);
}

/**
 * Map Hoogvliet's section label to a category — used only as a fallback when the
 * name is inconclusive. Never fed to categorize() as a hint: labels like
 * "Kaas, vleeswaren, tapas" hold several keywords ("vlees" inside "vleeswaren").
 * (Same trap as the PLUS/Dirk/AH section maps.)
 */
export function mapHoogvlietCategory(label: string | null | undefined): Category | null {
  switch ((label ?? "").trim()) {
    case "Aardappelen, groente, fruit": return Category.GROENTE;
    case "Vlees, vis, vegetarisch": return Category.VLEES;
    case "Kaas, vleeswaren, tapas": return Category.KAAS;
    case "Verse maaltijden, salades": return Category.HOUDBAAR;
    case "Zuivel, eieren, boter": return Category.ZUIVEL;
    case "Diepvries": return Category.DIEPVRIES;
    case "Bakkerij": return Category.BROOD_BANKET;
    case "Ontbijt, broodbeleg": return Category.ONTBIJT;
    case "Frisdrank, sappen": return Category.DRANKEN;
    case "Koffie, thee": return Category.KOFFIE;
    case "Bier, wijn":
    case "Slijterij": return Category.ALCOHOL;
    case "Chips, zoutjes, noten":
    case "Koek, snoep, chocolade": return Category.SNACKS_SNOEP;
    case "Pasta, rijst, oliën, wereldkeuken": return Category.PASTA_RIJST;
    case "Soepen, conserven, sauzen, kruiden": return Category.HOUDBAAR;
    case "Huishouden": return Category.HUISHOUDEN;
    case "Huisdier": return Category.HUISDIER;
    case "Gezondheid, drogisterij":
    case "Baby, kind": return Category.DROGISTERIJ;
    default: return null; // "Nieuw bij Hoogvliet", "Voordeelpakkers", "Bloemen, planten", …
  }
}

/**
 * Map one promotion item to a ScrapedOffer. Returns null for items that aren't a
 * shopping deal: free-delivery promos ("gsk", "Bij 12.50 gratis bezorging") and
 * anything without a usable name or sale price.
 */
export function parseItem(item: HvItem, period: HvPeriod, section: string | null): ScrapedOffer | null {
  const meta = item.promotion_meta_data ?? {};
  const offerText = item.discount_label?.replace(/\s+/g, " ").trim() || null;
  if (meta.actietype === "gsk" || /gratis bezorging/i.test(offerText ?? "")) return null;

  const core = (item.display_name || item.name || "").replace(/\s+/g, " ").trim();
  const brand = (item.brand?.value ?? "").trim();
  const name = brand && !core.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${core}` : core;
  if (!name || !item.sku) return null;

  const minPrice = item.price_range?.minimum_price;
  const saleNums = [
    ...priceNumbers(item.discount_label_bottom),
    ...priceNumbers(item.meta_promotion_price?.value),
  ];
  if (saleNums.length === 0) saleNums.push(...priceNumbers(minPrice?.final_price?.value));
  if (saleNums.length === 0) return null;
  const salePrice = Math.min(...saleNums);

  const origNums = priceNumbers(item.meta_original_price?.value);
  const originalPrice = origNums.length ? Math.min(...origNums) : null;
  const price = normalizePrice({ salePrice, originalPrice, offerText });

  const description = meta.promotie_beschrijving?.replace(/\s+/g, " ").trim() || null;
  // The description ("Potten van 200 gram") usually names the size; produce often
  // only has it in the label ("per 1000 gram").
  const { contentAmount, contentUnit } = parseContent([description, offerText].filter(Boolean).join(" "));

  const validFrom = parseHvDate(meta.valid_from) ?? parseHvDate(period.validFrom) ?? new Date();
  const validUntil =
    parseHvDate(meta.valid_to) ??
    parseHvDate(period.validTo) ??
    new Date(validFrom.getTime() + 7 * 864e5);

  const label = item.categories?.[0]?.name ?? section;
  const byName = categorize(name, [description]);
  const category =
    byName !== Category.HOUDBAAR && byName !== Category.OVERIG
      ? byName
      : mapHoogvlietCategory(label) ?? byName;

  return {
    name,
    brand: null,
    category,
    subcategory: label ?? null,
    storeCategory: label ?? null,
    description,
    imageUrl: item.thumbnail?.url ?? null,
    deepLink: `${ORIGIN}/aanbiedingen/${item.sku}`,
    salePrice: price.salePrice,
    originalPrice: price.originalPrice,
    discountPercent: price.discountPercent,
    offerText: price.offerText,
    contentAmount,
    contentUnit,
    validFrom,
    validUntil,
  };
}

/**
 * Since Dec 2026 hoogvliet.nl sometimes answers a plain HTTP request with a
 * short "Client Challenge" page (bot protection that needs a real browser
 * running JavaScript) instead of the offers. From GitHub Actions' datacenter IPs
 * it does so on most requests.
 */
export function isBotChallenge(html: string): boolean {
  return /<title>\s*Client Challenge\s*<\/title>/i.test(html) || html.includes("/_fs-ch-");
}

/** Pull the promotion periods out of the /aanbiedingen page's `__NEXT_DATA__`. */
export function extractPeriods(html: string): HvPeriod[] {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m && isBotChallenge(html)) {
    throw new Error("Hoogvliet served its bot-protection \"Client Challenge\" page instead of the offers.");
  }
  if (!m) throw new Error("Hoogvliet /aanbiedingen has no __NEXT_DATA__ (structure may have changed).");
  const periods = JSON.parse(m[1])?.props?.pageProps?.promotionPeriods;
  if (!Array.isArray(periods)) throw new Error("Hoogvliet __NEXT_DATA__ has no promotionPeriods.");
  return periods as HvPeriod[];
}

/** Every deal across all periods, deduped per (sku, week). */
export function parsePeriods(periods: HvPeriod[]): ScrapedOffer[] {
  const seen = new Set<string>();
  const offers: ScrapedOffer[] = [];
  for (const period of periods) {
    for (const group of period.groups ?? []) {
      for (const item of group.items ?? []) {
        const key = `${period.weekNr}:${item.sku}`;
        if (seen.has(key)) continue;
        const offer = parseItem(item, period, group.name ?? null);
        if (!offer) continue;
        seen.add(key);
        offers.push(offer);
      }
    }
  }
  return offers;
}

// --- Orchestration ----------------------------------------------------------

async function scrape(): Promise<ScrapedOffer[]> {
  const now = new Date();
  const periods = extractPeriods(await httpText(`${ORIGIN}/aanbiedingen`));
  if (process.env.SCRAPE_DEBUG) {
    for (const p of periods) {
      const n = (p.groups ?? []).reduce((acc, g) => acc + (g.items?.length ?? 0), 0);
      console.error(`  [hoogvliet] period ${p.weekNr}: ${n} items`);
    }
  }

  // Drop anything already past its validity; current + upcoming offers are kept
  // and coexist in the DB.
  const offers = parsePeriods(periods).filter((o) => o.validUntil >= now);
  if (process.env.SCRAPE_DEBUG) console.error(`  [hoogvliet] ${offers.length} offers`);
  if (offers.length === 0) {
    throw new Error("No deals found on Hoogvliet /aanbiedingen (structure may have changed).");
  }
  return offers;
}

export const hoogvliet: Scraper = {
  slug: "hoogvliet",
  name: "Hoogvliet",
  logoUrl: "https://logo.clearbit.com/hoogvliet.com",
  scrape,
};
