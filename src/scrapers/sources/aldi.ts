// src/scrapers/sources/aldi.ts
// Scraper for Aldi's weekly offers.
//
// aldi.nl is a Next.js app; the folder page is a graphical iPaper leaflet (page
// images, no data). But the offers page — aldi.nl/aanbiedingen.html — is
// server-rendered and inlines a FULLY STRUCTURED offer feed in its Next payload:
//   __NEXT_DATA__.props.pageProps.apiData  (a JSON string) →
//   [ ["OFFER_GET", { res: { algoliaDataMap: { <id>: <product>, … } } }], … ]
// Each product has a real price, an optional strike-through (was) price, a base
// (per-kg/l) price, its own category, image and validity window. So we do ONE
// GET and parse that — no headless browser, no OCR of leaflet images.
//
// Because Aldi gives a real was→now price, this is the one new source with
// genuine discounts: we route price/was/offerText through the shared
// normalize.ts, exactly like Hoogvliet, so discountPercent is computed by the
// one canonical rule (and multi-buys keep salePrice only).
//
// robots.txt (verified 2026-07-30): aldi.nl Disallows some region pages
// (/reg-*, /can/, /bal/, /mds/) and filtered/query URLs, but NOT
// /aanbiedingen.html. One plain GET with a desktop UA is within the rules.
import { decideCategory } from "../decide";
import { normalizePrice } from "../normalize";
import { parseSourceSize, type SourceSize } from "../source-size";
import type { ScrapedOffer, Scraper } from "../types";

const ORIGIN = "https://www.aldi.nl";
const OFFERS_URL = `${ORIGIN}/aanbiedingen.html`;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function httpText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "nl-NL,nl;q=0.9" },
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.text();
}

// --- Types mirroring the parts of the feed we use --------------------------

interface AldiPrice {
  priceValue?: number;
  strikePrice?: { strikePriceValue?: number };
  basePrice?: { basePriceValue?: number; basePriceScale?: string }[];
  priceTagLabels?: { promoText1?: string };
  validFrom?: number; // unix seconds
  validUntil?: number; // unix seconds
}
export interface AldiProduct {
  objectID?: string;
  name?: string;
  brandName?: string;
  isAvailable?: boolean;
  salesUnit?: string;
  mainCategoryID?: string;
  /** Free text under the name, e.g. "Potmaat: 12 cm", "100% katoen". On almost every product. */
  shortDescription?: string;
  /**
   * Aldi's own category tree, on a minority of products: { lvl0: ["Kaas en vleeswaren"],
   * lvl1: ["Kaas en vleeswaren > Kaas"] }. A product can sit in several trees,
   * including brand trees ("ALDI merken > My Vay").
   */
  hierarchicalCategories?: Record<string, string[] | undefined>;
  productSlug?: string;
  assets?: { type?: string; url?: string }[];
  currentPrice?: AldiPrice;
  promotionPrices?: AldiPrice[];
}

// --- Parsing (pure, exported for testing) ----------------------------------

/** Pull the current-week product list out of the inlined Next.js offer feed. */
export function parseAldiOffers(html: string): AldiProduct[] {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("Aldi: __NEXT_DATA__ not found (page structure changed).");

  let nextData: unknown;
  try {
    nextData = JSON.parse(m[1]);
  } catch {
    throw new Error("Aldi: __NEXT_DATA__ was not valid JSON.");
  }

  let apiData = (nextData as { props?: { pageProps?: { apiData?: unknown } } })?.props?.pageProps
    ?.apiData;
  if (typeof apiData === "string") {
    try {
      apiData = JSON.parse(apiData);
    } catch {
      throw new Error("Aldi: pageProps.apiData was not valid JSON.");
    }
  }
  if (!Array.isArray(apiData)) throw new Error("Aldi: unexpected apiData shape.");

  const entry = apiData.find((e) => Array.isArray(e) && e[0] === "OFFER_GET") as
    | [string, { res?: { algoliaDataMap?: Record<string, AldiProduct> } }]
    | undefined;
  const map = entry?.[1]?.res?.algoliaDataMap;
  if (!map || typeof map !== "object") {
    throw new Error("Aldi: OFFER_GET algoliaDataMap not found.");
  }
  return Object.values(map);
}

// --- Mapping (pure, exported for testing) ----------------------------------

/**
 * The store category to keep as evidence: every path at the deepest level of
 * `hierarchicalCategories`, joined with " | " (e.g. "Kaas en vleeswaren > Kaas").
 * Null when Aldi sends no hierarchy: `mainCategoryID` is then only the promotion
 * group "offer", which says nothing about the product.
 */
export function aldiStoreCategory(h: AldiProduct["hierarchicalCategories"]): string | null {
  if (!h) return null;
  const levels = Object.keys(h).filter((k) => /^lvl\d+$/.test(k) && h[k]?.length);
  if (levels.length === 0) return null;
  const deepest = levels.sort((a, b) => Number(a.slice(3)) - Number(b.slice(3))).pop()!;
  const paths = h[deepest]!.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  return paths.length ? paths.join(" | ") : null;
}

/** Dutch money string for an offerText, e.g. 3 → "3,00". */
function dutchEuro(n: number): string {
  return n.toFixed(2).replace(".", ",");
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Unix seconds → Date, or null. */
function unixToDate(sec: number | undefined): Date | null {
  if (typeof sec !== "number" || !Number.isFinite(sec)) return null;
  const d = new Date(sec * 1000);
  return isNaN(d.getTime()) ? null : d;
}

/** A price entry that is a deal: a struck-through (was) price, or a deal tag ("-22%", "2 VOOR", "-40 CENT"). */
function isDealPrice(p: AldiPrice | undefined): boolean {
  if (typeof p?.strikePrice?.strikePriceValue === "number") return true;
  return /%|\bvoor\b|\bcent\b|korting/i.test(p?.priceTagLabels?.promoText1 ?? "");
}

/**
 * The price entry to read: the one that is the deal. `currentPrice` is what the
 * product costs today and `promotionPrices` the deals, each with its own dates.
 * A deal that starts later this week (Aldi: Thursday, Friday or Saturday) is
 * only in `promotionPrices`, while `currentPrice` is still the regular price:
 * reading `currentPrice` first stored that regular price as the "deal", with no
 * was-price (Verse friet 1,67 for the 1,29 that starts on Friday; 16 December
 * 2026). Without any deal entry (an "OP=OP" special, which Aldi gives no
 * regular price), today's price is the offer, as before.
 */
export function dealPrice(product: Pick<AldiProduct, "currentPrice" | "promotionPrices">): AldiPrice | undefined {
  const entries = [product.currentPrice, ...(product.promotionPrices ?? [])];
  return entries.find(isDealPrice) ?? product.currentPrice ?? product.promotionPrices?.[0];
}

/**
 * The pack size of one Aldi product.
 *
 * Aldi states it in `salesUnit` ("750 g", "0.75 l", "6x330 ml", "4 stuks"), so
 * that label comes first. Working it out from the price per kg or litre is off
 * by rounding (Spruiten 1,19 at 1,59/kg gave 0.748 kg for a 750 g bag) and was
 * skipped for "2 VOOR" deals, whose price is for the bundle.
 *
 * A label that states no single size ("Per stuk", "175-250 g", "Ca. 200 g",
 * "750 ml/2-pack") means the product has none: the base price is NOT used then,
 * since it would put a size on a product Aldi sells without one. Only when the
 * label is missing is the size still worked out from the base price.
 *
 * Two Aldi label shapes the shared reader does not know:
 * - "Per kg" / "Per liter": sold by the kilo or litre, so one kg or l (as the
 *   base price gave before).
 * - "Inhoud: 4 stuks, 400 g", "5 stuks, 625 g": a piece count and the weight of
 *   the whole pack. The weight after the comma is the size.
 */
export function aldiSize(
  salesUnit: string | null | undefined,
  base: { basePriceValue?: number; basePriceScale?: string } | undefined,
  salePrice: number,
  isBundle: boolean,
): SourceSize | null {
  const label = (salesUnit ?? "").replace(/\s+/g, " ").trim();
  if (label) {
    const perUnit = label.match(/^per\s+(kg|kilo|kilogram|l|liter)\.?$/i);
    if (perUnit) return { contentAmount: 1, contentUnit: /^l/i.test(perUnit[1]) ? "l" : "kg" };
    const countThenWeight = label.match(/^(?:inhoud:\s*)?(?:ca\.?\s*)?\d+\s+[a-z]+,\s*([^,]+)$/i);
    if (countThenWeight) {
      const weight = parseSourceSize(countThenWeight[1]);
      return weight && weight.contentUnit !== "stuk" ? weight : null;
    }
    return parseSourceSize(label);
  }
  // No label: work the size out from the base price, as before. Not for a
  // bundle, whose price is for several packs.
  if (isBundle || typeof base?.basePriceValue !== "number" || !(base.basePriceValue > 0)) return null;
  const unit = base.basePriceScale;
  if (unit !== "kg" && unit !== "l") return null;
  return { contentAmount: round3(salePrice / base.basePriceValue), contentUnit: unit };
}

/**
 * Map one Aldi product to a ScrapedOffer, or null if it isn't a usable offer.
 * Prices flow through normalize.ts: a strike-through price yields a real
 * discountPercent; a "N VOOR" tag is treated as a multi-buy (bundle price kept
 * in salePrice, no synthesised percentage).
 */
export function productToOffer(product: AldiProduct, today = new Date()): ScrapedOffer | null {
  const name = product.name?.trim();
  if (!name) return null;
  if (product.isAvailable === false) return null;

  const price = dealPrice(product);
  const salePrice = typeof price?.priceValue === "number" ? price.priceValue : null;
  if (salePrice == null || salePrice <= 0) return null;

  const strike = price?.strikePrice?.strikePriceValue;
  const originalPrice = typeof strike === "number" ? strike : null;

  // "2 VOOR" etc.: priceValue is the bundle price for N (matches AH X-for-Y).
  // Build the offerText so normalize keeps salePrice and drops the (bundle) was
  // price rather than inventing a percentage.
  const promoText1 = price?.priceTagLabels?.promoText1?.trim() ?? "";
  const nFor = promoText1.match(/^(\d+)\s*voor$/i);
  const offerTextIn = nFor ? `${nFor[1]} voor ${dutchEuro(salePrice)}` : null;

  const norm = normalizePrice({ salePrice, originalPrice, offerText: offerTextIn });

  // Aldi's own size label first; the base price only when there is no label.
  const size = aldiSize(product.salesUnit, price?.basePrice?.[0], salePrice, nFor != null);
  const contentAmount = size?.contentAmount ?? null;
  const contentUnit = size?.contentUnit ?? null;

  const image =
    (product.assets?.find((a) => a.type === "primary") ?? product.assets?.[0])?.url ?? null;
  const deepLink = product.productSlug ? `${ORIGIN}/product/${product.productSlug}.html` : null;
  const validFrom = unixToDate(price?.validFrom) ?? today;
  const validUntil = unixToDate(price?.validUntil) ?? new Date(today.getTime() + 7 * 864e5);

  const storeCategory = aldiStoreCategory(product.hierarchicalCategories);
  const decided = decideCategory({
    store: "aldi",
    name,
    hints: [product.brandName, product.salesUnit, product.mainCategoryID],
    storeCategory,
  });

  return {
    name,
    brand: product.brandName?.trim() || null,
    category: decided.category,
    categorySource: decided.categorySource,
    subcategory: product.mainCategoryID ?? null,
    storeCategory,
    description: product.shortDescription?.replace(/\s+/g, " ").trim() || null,
    imageUrl: image,
    deepLink,
    salePrice: norm.salePrice,
    originalPrice: norm.originalPrice,
    discountPercent: norm.discountPercent,
    offerText: norm.offerText,
    contentAmount,
    contentUnit,
    validFrom,
    validUntil,
  };
}

// --- Orchestration ----------------------------------------------------------

async function scrape(): Promise<ScrapedOffer[]> {
  const html = await httpText(OFFERS_URL);
  const products = parseAldiOffers(html);
  if (process.env.SCRAPE_DEBUG) console.error(`  [aldi] ${products.length} products in feed`);

  const today = new Date();
  const byKey = new Map<string, ScrapedOffer>();
  for (const product of products) {
    const offer = productToOffer(product, today);
    if (!offer) continue;
    const key = product.objectID ?? offer.name;
    if (!byKey.has(key)) byKey.set(key, offer);
  }

  const offers = [...byKey.values()];
  if (process.env.SCRAPE_DEBUG) console.error(`  [aldi] ${offers.length} offers`);
  if (offers.length === 0) {
    throw new Error("No Aldi offers found (page structure may have changed).");
  }
  return offers;
}

export const aldi: Scraper = {
  slug: "aldi",
  name: "Aldi",
  logoUrl: "https://logo.clearbit.com/aldi.nl",
  scrape,
};
