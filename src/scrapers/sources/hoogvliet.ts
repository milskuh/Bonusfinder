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
import { decideCategory } from "../decide";
import { normalizePrice } from "../normalize";
import { sourceSizeFromParts } from "../source-size";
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
  /** The shelf products a promotion covers ("Coca-Cola": the 0,5 l and the 4-pack). */
  child_skus?: string[] | null;
  enabled_child_skus?: string[] | null;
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
  /** The shelf product's own size, on single-product deals: { volume: "750", unit: "Gram" }. */
  sub_title_attributes?: { volume?: string | number | null; unit?: string | null } | null;
};

export type HvPeriod = {
  weekNr?: string;
  validFrom?: string;
  validTo?: string;
  groups?: { slug?: string; name?: string; items?: HvItem[] }[];
};

// --- Pure parsing helpers (exported for testing) ---------------------------

const STATIC = "https://static.hoogvliet.nl/ecom";

/**
 * The promotion's own photo, then the regular photos of the products it covers
 * (static.hoogvliet.nl/ecom/product/<sku>.jpg). Hoogvliet sometimes lists a
 * promotion photo it never uploaded (week 50 of 2026: Coca-Cola 202650216 and
 * Kerstster 202650185 answered 404); persist.ts checks the links and takes the
 * first that works (image-check.ts).
 */
export function hoogvlietImages(item: Pick<HvItem, "thumbnail" | "child_skus" | "enabled_child_skus">): {
  imageUrl: string | null;
  imageFallbacks: string[];
} {
  const skus = [...(item.enabled_child_skus ?? []), ...(item.child_skus ?? [])].filter((s) => /^\d+$/.test(s));
  return {
    imageUrl: item.thumbnail?.url ?? null,
    imageFallbacks: [...new Set(skus)].map((sku) => `${STATIC}/product/${sku}.jpg`),
  };
}

/** Extract euro amounts from a price blob, e.g. "4.50 - 5.69" → [4.5, 5.69]. */
export function priceNumbers(text: string | number | null | undefined): number[] {
  if (text == null) return [];
  if (typeof text === "number") return Number.isFinite(text) && text > 0 ? [text] : [];
  const compact = text.replace(/\s+/g, "");
  const matches = compact.match(/\d+[.,]\d{2}/g) ?? [];
  return matches.map((m) => parseFloat(m.replace(",", "."))).filter((n) => n > 0);
}

type Content = { contentAmount: number | null; contentUnit: string | null };
const NO_CONTENT: Content = { contentAmount: null, contentUnit: null };

function toBaseUnit(value: number, unit: string): Content {
  switch (unit) {
    case "kilogram": case "kilo": case "kg": return { contentAmount: value, contentUnit: "kg" };
    case "gram": case "gr": case "g": return { contentAmount: value / 1000, contentUnit: "kg" };
    case "liter": case "litre": case "l": return { contentAmount: value, contentUnit: "l" };
    case "ml": return { contentAmount: value / 1000, contentUnit: "l" };
    case "cl": return { contentAmount: value / 100, contentUnit: "l" };
    case "stuks": case "stuk": return { contentAmount: value, contentUnit: "stuk" };
    default: return NO_CONTENT;
  }
}

// A crate or pack of single bottles or cans: "Krat met 24 flesjes van 0,3 liter",
// "Pak met 4 blikken van 0,25 liter". Before 12 December 2026 the parser took the
// first size it saw, one flesje, so a crate of Hertog Jan for 15,49 came out at
// 51,63 per litre. A number before the pack ("2 pakken met …" on a 1 + 1 gratis)
// is how many packs the deal takes, not part of the size, and is left out here.
const PACK =
  /\b(?:krat|kratten|pak|pakken|tray|doos|dozen)\s+met\s+(\d+(?:\s*(?:of|-)\s*\d+)?)\s+(?:blikken|blikjes|flesjes|flessen|bekers|bekertjes|pakjes|potjes)(?:\s+of\s+(?:blikken|blikjes|flesjes|flessen))?\s+(?:van|à)\s+(\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?)\s*(kilogram|kilo|kg|gram|gr|g|liter|litre|ml|cl|l)\b/;

/** Parse a pack size out of the description, normalised to kg / l / stuk. */
export function parseContent(description: string | null): Content {
  if (!description) return NO_CONTENT;
  const text = description.toLowerCase();
  const pack = text.match(PACK);
  if (pack) {
    const [, count, size, unit] = pack;
    // "4 of 6 blikken", "van 0,3 - 0,5 liter": the price is for any of them, so
    // no size (and no price per litre) beats a wrong one.
    if (!/^\d+$/.test(count) || size.includes("-")) return NO_CONTENT;
    const one = toBaseUnit(parseFloat(size.replace(",", ".")), unit);
    if (one.contentAmount == null) return NO_CONTENT;
    return { contentAmount: Math.round(Number(count) * one.contentAmount * 1e4) / 1e4, contentUnit: one.contentUnit };
  }
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*(?:-\s*\d+(?:[.,]\d+)?\s*)?(kilogram|kilo|kg|gram|gr|g|liter|litre|ml|cl|l|stuks|stuk)\b/);
  if (!m) return NO_CONTENT;
  return toBaseUnit(parseFloat(m[1].replace(",", ".")), m[2]);
}

/**
 * The pack size of one deal. The description ("Potten van 200 gram") usually
 * names it; produce often only has it in the label ("per 1000 gram"). Those
 * stay first: for a crate the description counts the bottles ("Doos met 24
 * flesjes van 0.25 liter" → 6 l) where the shelf product says "24 Stuks".
 *
 * When neither names a size, the shelf product's own `sub_title_attributes`
 * fill the gap (Luxe kipdijrollade: "Per stuk", but 750 Gram). Hoogvliet sends
 * them only on single-product deals; one piece ("1 Stuk") is no size.
 */
export function hoogvlietSize(
  item: Pick<HvItem, "sub_title_attributes">,
  description: string | null,
  offerText: string | null,
): Content {
  const fromText = parseContent([description, offerText].filter(Boolean).join(" "));
  if (fromText.contentAmount != null) return fromText;
  const attrs = item.sub_title_attributes;
  return sourceSizeFromParts(attrs?.volume, attrs?.unit) ?? NO_CONTENT;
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
  // "Vast Laag" is Hoogvliet's fixed low price: the deal price is the regular
  // price (Luxe gourmetschotel 12,99 against 12,99), and the only label is the
  // unit ("per stuk"). Not a discount, so not a deal on this site. Checked on
  // hoogvliet.nl on 16 December 2026: all 27 deals without an original price were
  // "Vast Laag"; every other deal type has one.
  if (meta.actietype?.trim().toLowerCase() === "vast laag" && originalPrice == null) return null;
  const price = normalizePrice({ salePrice, originalPrice, offerText });

  const description = meta.promotie_beschrijving?.replace(/\s+/g, " ").trim() || null;
  const { contentAmount, contentUnit } = hoogvlietSize(item, description, offerText);

  const validFrom = parseHvDate(meta.valid_from) ?? parseHvDate(period.validFrom) ?? new Date();
  const validUntil =
    parseHvDate(meta.valid_to) ??
    parseHvDate(period.validTo) ??
    new Date(validFrom.getTime() + 7 * 864e5);

  const label = item.categories?.[0]?.name ?? section;
  // The section label goes through the taxonomy map (taxonomy.ts), never in as
  // keyword text: "Kaas, vleeswaren, tapas" holds "vlees".
  const decided = decideCategory({ store: "hoogvliet", name, hints: [description], storeCategory: label });

  return {
    name,
    brand: null,
    category: decided.category,
    categorySource: decided.categorySource,
    subcategory: label ?? null,
    storeCategory: label ?? null,
    description,
    ...hoogvlietImages(item),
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
