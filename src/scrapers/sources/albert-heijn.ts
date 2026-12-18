// src/scrapers/sources/albert-heijn.ts
// Scraper for Albert Heijn's weekly "Bonus" offers.
//
// AH's website (ah.nl/bonus) renders the offers from its public mobile API at
// api.ah.nl — a clean JSON source (the same one the AH app uses), so we use that
// directly rather than scraping the Akamai-protected website HTML.
//
//   1. POST /mobile-auth/v1/auth/token/anonymous  → anonymous bearer token
//   2. GET  /mobile-services/bonuspage/v3/metadata → current period + a list of
//      category "sections" (Vlees, Kaas, Frisdrank, …), each with a section URL
//   3. GET  each section → `bonusGroup`s (the deal cards shown on the bonus page)
//
// Each bonusGroup is a promotion ("Alle Beemster 25% korting", "2 voor 4.99",
// "1+1 gratis"). AH is promotion-centric: a fixed-price / X-for-Y deal carries a
// euro price, but a percentage or 1+1 deal has none — hence salePrice is
// optional. Discount data comes structured in `discountLabels`.
//
// A section also lists deals on ONE product as `product` entries instead of
// groups (AH Rundergehakt 500 gram "VOOR 4.49", Blauwe bessen "voor 3.69"). These
// carry what a group lacks: the regular price (priceBeforeBonus), the bonus
// price (currentPrice) and the regular price per kg or litre. Until 16 December
// 2026 the scraper read only groups, so these deals (54 that week, 21 of them
// real discounts) never reached the site. See parseBonusProduct.
//
// A group lists no prices, but its products do: bonuspage/v1/segment gives
// each product's regular and bonus price. For a group where every product has
// its own bonus price ("1 euro korting", "25% korting", "voor 2.99") we fetch
// that, so the card shows "€ 2,59–5,25, was € 3,59–6,25" instead of only
// "€ 1,00 korting" (until 17 December 2026). See groupPrices.
//
// Pack size: a group's products each carry AH's own size label
// (`salesUnitSize`: "500 g", "4 x 1,5 l", "per stuk") in the same segment
// request. A deal gets a size only when every product has the same one
// (segmentSize, source-size.ts). For a deal that has no size from its name,
// from its own prices or from a segment already fetched for prices, the segment
// is asked once and the answer remembered (size-memo.ts, PackSizeMemo): about 86
// requests on the first run, after that only for new deals. Until 18 December
// 2026 AH deals had a size only when one product was priced (80% had none).
//
// "Feestfavoriet" (DISCOUNT_FESTIVE_FAVOURITE) is AH's holiday pick at the
// regular price: AH marks it isBonus false. Not a discount, so not a deal here.
//
// NEXT week: AH exposes only the current period, and gates the next one behind a
// `nextPeriodVisibleFrom` date (a Friday). Until then next week is unreachable
// (the `date=` param returns nothing), so the "next week" feed is simply empty
// for AH until ~Friday, then fetchUpcomingOffers() picks it up. No placeholders.
//
// robots.txt: api.ah.nl is the app API (not the Disallowed www.ah.nl/data paths)
// and /bonus itself is crawlable. We stay gentle: sequential, a short delay and
// a realistic app user-agent.
import { decideCategory } from "../decide";
import { normalizePrice } from "../normalize";
import { parseSizeFromText, productMatchKey } from "../product-match";
import type { SizeMemo } from "../size-memo";
import { parseSourceSize, sharedSize, type SourceSize } from "../source-size";
import type { ScrapeContext, ScrapedOffer, Scraper } from "../types";

const API = "https://api.ah.nl";
const USER_AGENT = "Appie/8.22.3 Model/phone Android/13";
const APPLICATION = "AHWEBSHOP";
const REQUEST_DELAY_MS = 800; // the API is fast; a short courtesy pause.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- API client -------------------------------------------------------------

async function anonymousToken(): Promise<string> {
  const res = await fetch(`${API}/mobile-auth/v1/auth/token/anonymous`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
    body: JSON.stringify({ clientId: "appie" }),
  });
  if (!res.ok) throw new Error(`AH auth failed → ${res.status}`);
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("AH auth returned no access_token");
  return json.access_token;
}

async function apiJson<T>(path: string, token: string): Promise<T> {
  const url = path.startsWith("http") ? path : `${API}/mobile-services/${path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": USER_AGENT,
      "x-application": APPLICATION,
      Accept: "application/json",
    },
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.json() as Promise<T>;
}

// --- Types mirroring the parts of the API response we use ------------------

interface DiscountLabel {
  code?: string;
  price?: number | null;
  percentage?: number | null;
}
export interface BonusGroup {
  offerId?: number;
  segmentId?: number;
  segmentDescription?: string;
  discountDescription?: string;
  category?: string;
  discountLabels?: DiscountLabel[];
  images?: { width: number; url: string }[];
  validityPeriod?: { start?: string; end?: string };
  bonusStartDate?: string;
  bonusEndDate?: string;
}
/** A deal on one product, listed in a section beside the groups. */
export interface BonusProduct {
  webshopId?: number;
  title?: string;
  images?: { width: number; url: string }[];
  bonusStartDate?: string;
  bonusEndDate?: string;
  /** The deal as AH words it: "VOOR 4.49", "40% korting", "Online 1+1 gratis". */
  bonusMechanism?: string;
  discountLabels?: (DiscountLabel & { count?: number; unit?: string; defaultDescription?: string })[];
  /** Regular price of one item. */
  priceBeforeBonus?: number | null;
  /** Bonus price of one item (per `count` gram on a weight deal); null without one. */
  currentPrice?: number | null;
  /** False for a product that is on the bonus page without a discount (Feestfavoriet). */
  isBonus?: boolean;
  /** "normale prijs per kg €6.58": the REGULAR price per kg / litre / stuk. */
  unitPriceDescription?: string | null;
  /** AH's own pack-size label: "500 g", "4 x 1,5 l", "per stuk", "2-3 pers|15 min". */
  salesUnitSize?: string | null;
  /** The product's own deal (a section's single-product entry): its segment. */
  segmentId?: string | number;
  mainCategory?: string;
}
interface BonusSection {
  bonusGroupOrProducts?: { bonusGroup?: BonusGroup; product?: BonusProduct }[];
}
interface UrlMeta { url: string; bonusType?: string }
interface Period {
  bonusStartDate?: string;
  bonusEndDate?: string;
  /** Date (a Friday) from which AH exposes the NEXT period. Empty until then. */
  nextPeriodVisibleFrom?: string;
  tabs?: { description?: string; urlMetadataList?: UrlMeta[] }[];
}
interface Metadata {
  periods?: Period[];
}

// --- Pure mapping (exported for testing) -----------------------------------

// AH's dates are Dutch calendar days. Reading them in the machine's timezone made
// an offer end at 23:59:59 UTC on CI, which is 00:59 (winter) or 01:59 (summer)
// the next day in the Netherlands. Resolve them in Europe/Amsterdam instead, with
// Intl (the same zone the site formats dates in), so the result doesn't depend on
// where the scrape runs.
const NL_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Amsterdam",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** How far Amsterdam wall-clock time is ahead of UTC at instant `t` (ms). */
function amsterdamOffsetMs(t: number): number {
  const p: Record<string, number> = {};
  for (const { type, value } of NL_PARTS.formatToParts(new Date(t))) p[type] = Number(value);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(t / 1000) * 1000;
}

/** The instant the Amsterdam wall clock reads y-mo-d h:mi:s. */
function amsterdamTime(y: number, mo: number, d: number, h: number, mi: number, s: number): Date {
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, s);
  // The first guess can sit on the far side of a DST change; a second pass with
  // the offset at the guessed instant settles it. (00:00 and 23:59:59 are never
  // in the skipped or repeated hour, which falls at 02:00–03:00.)
  const guess = asUtc - amsterdamOffsetMs(asUtc);
  return new Date(asUtc - amsterdamOffsetMs(guess));
}

/**
 * Parse a date-only string ("2026-08-02") as the start (00:00:00) or end
 * (23:59:59) of that day in Dutch time: 23:00 / 22:59:59 UTC in winter,
 * 22:00 / 21:59:59 UTC in summer. Null for anything that isn't a real date.
 */
export function asDate(s: string | undefined, endOfDay = false): Date | null {
  const m = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return null; // e.g. 2026-02-30
  return endOfDay ? amsterdamTime(y, mo, d, 23, 59, 59) : amsterdamTime(y, mo, d, 0, 0, 0);
}

/**
 * Map one AH bonusGroup to a ScrapedOffer. Returns null if it lacks a name.
 *
 * Price/discount come from `discountLabels`:
 *   DISCOUNT_FIXED_PRICE / DISCOUNT_X_FOR_Y → `price` is the (bundle) sale price
 *   DISCOUNT_PERCENTAGE                      → `percentage` is the discount
 *   DISCOUNT_X_PLUS_Y_FREE / BONUS           → neither (offerText only)
 */
export function parseBonusGroup(g: BonusGroup, today = new Date()): ScrapedOffer | null {
  const name = g.segmentDescription?.trim();
  if (!name) return null;

  const label = g.discountLabels?.[0] ?? {};
  if (label.code === "DISCOUNT_FESTIVE_FAVOURITE") return null; // regular price, see the header
  const salePrice = typeof label.price === "number" ? label.price : null;
  const discountPercent =
    label.code === "DISCOUNT_PERCENTAGE" && typeof label.percentage === "number"
      ? label.percentage
      : null;

  // Prefer a mid-size image (708px is the largest AH serves for these).
  const image = [...(g.images ?? [])].sort((a, b) => b.width - a.width)[0]?.url ?? null;

  const validFrom = asDate(g.validityPeriod?.start ?? g.bonusStartDate) ?? today;
  const validUntil =
    asDate(g.validityPeriod?.end ?? g.bonusEndDate, true) ?? new Date(today.getTime() + 7 * 864e5);

  // The section AH filed the deal under, through the taxonomy map (taxonomy.ts).
  const decided = decideCategory({ store: "ah", name, storeCategory: g.category });

  return {
    name,
    brand: null,
    category: decided.category,
    categorySource: decided.categorySource,
    subcategory: g.category ?? null,
    storeCategory: g.category ?? null,
    description: null,
    imageUrl: image,
    deepLink: null, // AH bonus groups have no stable per-deal public URL.
    salePrice,
    originalPrice: null, // A group lists none; its products do (groupPrices).
    discountPercent,
    offerText: g.discountDescription?.trim() || null,
    contentAmount: null,
    contentUnit: null,
    validFrom,
    validUntil,
  };
}

/** The regular price per unit in "normale prijs per kg €6.58", as content units. */
function regularUnitPrice(desc: string | null | undefined): { price: number; unit: string } | null {
  const m = desc?.toLowerCase().match(/per\s+(kg|kilo|liter|l|stuk)\s*€\s*(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const price = parseFloat(m[2].replace(",", "."));
  if (!(price > 0)) return null;
  const unit = m[1] === "kilo" ? "kg" : m[1] === "liter" ? "l" : m[1];
  return { price, unit };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Map one single-product deal (a section's `product` entry) to a ScrapedOffer,
 * or null when it isn't a discount (isBonus false: Feestfavoriet) or has no name.
 *
 * The deal reads as on a group (discountLabels), plus what only a product has:
 *   * one item at a bonus price (FIXED_PRICE "VOOR 4.49", AMOUNT "1 euro
 *     korting", PERCENTAGE "40% korting"): salePrice is currentPrice and the
 *     regular price priceBeforeBonus, so normalize.ts gives the real percentage;
 *   * a set (X_FOR_Y "2 voor 3.99"): the set price, as on a group, no was-price;
 *   * free items (X_PLUS_Y_FREE, ONE_FREE "2e gratis"): no price, as on a group
 *     (currentPrice is then the price per item when buying the set, which
 *     next to "1+1 gratis" would read as the price of the deal);
 *   * a weight price (WEIGHT "per 100 gram voor 0.99"): the price per 100 gram,
 *     no was-price (the regular price is for the whole pack).
 * The pack size comes from the regular price over the regular price per kg or
 * litre, so the site shows the deal's own price per kg; on a weight deal the
 * size is the weight the price is for.
 */
export function parseBonusProduct(
  p: BonusProduct,
  sectionCategory: string | null,
  today = new Date(),
): ScrapedOffer | null {
  const name = p.title?.replace(/\s+/g, " ").trim();
  if (!name || p.isBonus === false) return null;
  const label = p.discountLabels?.[0] ?? {};
  if (label.code === "DISCOUNT_FESTIVE_FAVOURITE") return null;

  const regular = typeof p.priceBeforeBonus === "number" && p.priceBeforeBonus > 0 ? p.priceBeforeBonus : null;
  const current = typeof p.currentPrice === "number" && p.currentPrice > 0 ? p.currentPrice : null;
  const labelPrice = typeof label.price === "number" && label.price > 0 ? label.price : null;
  const offerTextIn = p.bonusMechanism?.replace(/^\s*online\s+/i, "").replace(/\s+/g, " ").trim() || null;

  const oneItem = ["DISCOUNT_FIXED_PRICE", "DISCOUNT_AMOUNT", "DISCOUNT_PERCENTAGE"].includes(label.code ?? "");
  const freeItems = ["DISCOUNT_X_PLUS_Y_FREE", "DISCOUNT_ONE_FREE"].includes(label.code ?? "");
  const weight = label.code === "DISCOUNT_WEIGHT";

  const salePrice = freeItems ? null : oneItem ? (current ?? labelPrice) : (labelPrice ?? current);
  const norm =
    salePrice != null
      ? normalizePrice({ salePrice, originalPrice: oneItem ? regular : null, offerText: offerTextIn })
      : { salePrice: null, originalPrice: null, discountPercent: null, offerText: offerTextIn };
  const discountPercent =
    label.code === "DISCOUNT_PERCENTAGE" && typeof label.percentage === "number" ? label.percentage : norm.discountPercent;

  let contentAmount: number | null = null;
  let contentUnit: string | null = null;
  const perUnit = regularUnitPrice(p.unitPriceDescription);
  if (weight) {
    const grams = typeof label.count === "number" && /gram/i.test(label.unit ?? "") ? label.count : null;
    if (grams) [contentAmount, contentUnit] = [grams / 1000, "kg"];
  } else if (oneItem && regular != null && perUnit) {
    [contentAmount, contentUnit] = [round3(regular / perUnit.price), perUnit.unit];
  }

  const image = [...(p.images ?? [])].sort((a, b) => b.width - a.width)[0]?.url ?? null;
  const validFrom = asDate(p.bonusStartDate) ?? today;
  const validUntil = asDate(p.bonusEndDate, true) ?? new Date(today.getTime() + 7 * 864e5);
  const storeCategory = sectionCategory || p.mainCategory || null;
  const decided = decideCategory({ store: "ah", name, storeCategory: storeCategory ?? undefined });

  return {
    name,
    brand: null,
    category: decided.category,
    categorySource: decided.categorySource,
    subcategory: storeCategory,
    storeCategory,
    description: null,
    imageUrl: image,
    deepLink: p.webshopId ? `https://www.ah.nl/producten/product/wi${p.webshopId}` : null,
    salePrice: norm.salePrice,
    originalPrice: norm.originalPrice,
    discountPercent,
    offerText: norm.offerText,
    contentAmount,
    contentUnit,
    validFrom,
    validUntil,
  };
}

/**
 * Deals where every product has its own bonus price to buy alone: "1 euro
 * korting", "25% korting", "voor 2.99". A group of these lists no price, but
 * its products do (fetchGroupProducts). Sets ("2 voor 4.99"), free items and
 * "2e halve prijs" have no such price per product, so they stay as they are.
 */
const ONE_ITEM_CODES: ReadonlySet<string> = new Set([
  "DISCOUNT_FIXED_PRICE",
  "DISCOUNT_AMOUNT",
  "DISCOUNT_PERCENTAGE",
]);

/** True for a group whose products carry a bonus price each (see ONE_ITEM_CODES). */
export function wantsGroupPrices(g: BonusGroup): boolean {
  return g.segmentId != null && ONE_ITEM_CODES.has(g.discountLabels?.[0]?.code ?? "");
}

/** The prices of a group, from its products. */
export interface GroupPrices {
  /** The lowest bonus price and the lowest regular price. */
  salePrice: number;
  originalPrice: number;
  /** The highest of each, or null when that price is the same for every product. */
  salePriceMax: number | null;
  originalPriceMax: number | null;
  /** AH's own percentage on a "25% korting" deal, else the smallest real one. */
  discountPercent: number;
  /** With one product: its page and pack size, as on a single-product deal. */
  deepLink: string | null;
  contentAmount: number | null;
  contentUnit: string | null;
}

const PRICE_EPSILON = 0.005;

/**
 * The prices to show for a group, from its products (bonuspage/v1/segment):
 * the cheapest and dearest bonus price, and the cheapest and dearest regular
 * price. AH "1 euro korting" on six kinds of chicken is 2,59–5,25, was
 * 3,59–6,25. Only products that are on bonus with both prices, the bonus price
 * below the regular one. The percentage is AH's own on a percentage deal, and
 * otherwise the smallest of the products' (never more than any product gets).
 * Null when no product qualifies.
 */
export function groupPrices(g: BonusGroup, products: BonusProduct[]): GroupPrices | null {
  const label = g.discountLabels?.[0] ?? {};
  if (!ONE_ITEM_CODES.has(label.code ?? "")) return null;
  const priced = products.filter(
    (p) =>
      p.isBonus !== false &&
      typeof p.currentPrice === "number" &&
      typeof p.priceBeforeBonus === "number" &&
      p.currentPrice > 0 &&
      p.priceBeforeBonus - p.currentPrice >= PRICE_EPSILON,
  ) as (BonusProduct & { currentPrice: number; priceBeforeBonus: number })[];
  if (priced.length === 0) return null;

  const sale = priced.map((p) => p.currentPrice);
  const regular = priced.map((p) => p.priceBeforeBonus);
  const lowest = Math.min(...sale);
  const highest = Math.max(...sale);
  const regularLow = Math.min(...regular);
  const regularHigh = Math.max(...regular);

  const percent =
    label.code === "DISCOUNT_PERCENTAGE" && typeof label.percentage === "number"
      ? label.percentage
      : Math.min(...priced.map((p) => Math.round(((p.priceBeforeBonus - p.currentPrice) / p.priceBeforeBonus) * 100)));

  const only = priced.length === 1 ? priced[0] : null;
  // AH's own size labels first. Only one priced product without a label keeps
  // the size worked out from its regular price over its price per kg or litre.
  const listed = segmentSize(products);
  const perUnit = only && !only.salesUnitSize ? regularUnitPrice(only.unitPriceDescription) : null;
  const derived = only && perUnit ? { contentAmount: round3(only.priceBeforeBonus / perUnit.price), contentUnit: perUnit.unit } : null;
  const size = sizeForName(g.segmentDescription ?? "", listed) ?? derived;
  return {
    salePrice: lowest,
    originalPrice: regularLow,
    salePriceMax: highest - lowest >= PRICE_EPSILON ? highest : null,
    // A range from the lowest to the highest regular price, also when the bonus
    // price is one ("voor 1.49" on Croky bags of 1,59 to 2,39).
    originalPriceMax: regularHigh - regularLow >= PRICE_EPSILON ? regularHigh : null,
    discountPercent: percent,
    deepLink: only?.webshopId ? `https://www.ah.nl/producten/product/wi${only.webshopId}` : null,
    contentAmount: size?.contentAmount ?? null,
    contentUnit: size?.contentUnit ?? null,
  };
}

/**
 * The one pack size every product of a segment has, from AH's own labels
 * (salesUnitSize), or null. Products not on bonus (Feestfavoriet) don't count.
 */
export function segmentSize(products: readonly BonusProduct[]): SourceSize | null {
  return sharedSize(products.filter((p) => p.isBonus !== false).map((p) => parseSourceSize(p.salesUnitSize)));
}

/**
 * The size to send for a deal of this name: the size the products give, unless
 * the name states another one. The name's size is what the deal is matched on
 * when no size is sent (product-match.ts); a conflicting one would move it.
 */
export function sizeForName(name: string, size: SourceSize | null): SourceSize | null {
  if (!size || !parseSizeFromText(name).size) return size;
  return productMatchKey({ name, brand: null, ...size }) === productMatchKey({ name, brand: null }) ? size : null;
}

/** The offer with this size, when it had none. */
function withSize(offer: ScrapedOffer, size: SourceSize | null): ScrapedOffer {
  return size && offer.contentAmount == null ? { ...offer, ...size } : offer;
}

/** The offer with its group's prices (groupPrices). */
export function withGroupPrices(offer: ScrapedOffer, prices: GroupPrices): ScrapedOffer {
  return {
    ...offer,
    salePrice: prices.salePrice,
    originalPrice: prices.originalPrice,
    salePriceMax: prices.salePriceMax,
    originalPriceMax: prices.originalPriceMax,
    discountPercent: prices.discountPercent,
    deepLink: prices.deepLink ?? offer.deepLink,
    contentAmount: prices.contentAmount ?? offer.contentAmount,
    contentUnit: prices.contentUnit ?? offer.contentUnit,
  };
}

// --- Orchestration ----------------------------------------------------------

/** Section types that are Albert Heijn's own supermarket offers (not Gall/Etos). */
const KEEP_BONUS_TYPES = new Set(["NATIONAL", "AHONLINE"]);

/** The "Alle Bonus" tab's sections that are AH's own (drop Gall/Etos + SPOTLIGHT). */
function nationalSections(meta: Metadata): UrlMeta[] {
  const tab =
    meta.periods?.[0]?.tabs?.find((t) => /alle bonus/i.test(t.description ?? "")) ??
    meta.periods?.[0]?.tabs?.[0];
  return (tab?.urlMetadataList ?? []).filter(
    (s) => s.bonusType && KEEP_BONUS_TYPES.has(s.bonusType),
  );
}

/** The section's own category ("Groente, aardappelen") from its URL, as on its groups. */
function sectionCategoryOf(url: string): string | null {
  const m = url.match(/[?&]category=([^&]+)/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1].replace(/\+/g, " "));
  } catch {
    return null;
  }
}

/**
 * The products of one group, with their prices (bonuspage/v1/segment). AH wants
 * a date inside the bonus period; the group's first day is one. Empty on any
 * failure: the group then keeps its deal text, as before.
 */
async function fetchGroupProducts(g: BonusGroup, token: string): Promise<BonusProduct[]> {
  const segment = segmentOf(g);
  return (segment && (await fetchSegment(segment, token))) ?? [];
}

interface SegmentRef {
  segmentId: string;
  date: string;
}

/** A deal's segment and a date inside its bonus period, or null without one. */
function segmentOf(d: BonusGroup | BonusProduct): SegmentRef | null {
  const date = ("validityPeriod" in d ? d.validityPeriod?.start : undefined) ?? d.bonusStartDate;
  const id = d.segmentId;
  if (id == null || !/^\d+$/.test(String(id)) || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { segmentId: String(id), date };
}

/** A segment's products, or null when the request failed (never remembered). */
async function fetchSegment(s: SegmentRef, token: string): Promise<BonusProduct[] | null> {
  try {
    const data = await apiJson<{ products?: BonusProduct[] }>(
      `bonuspage/v1/segment?segmentId=${s.segmentId}&date=${s.date}`,
      token,
    );
    return data.products ?? [];
  } catch (err) {
    if (process.env.SCRAPE_DEBUG) console.error(`  [ah] segment ${s.segmentId}: ${(err as Error).message}`);
    return null;
  }
}

/**
 * Whether to ask a deal's segment for its pack size: it has none yet (from its
 * prices or name) and the memo doesn't know it. A known answer is applied.
 */
export function sizeStep(
  offer: ScrapedOffer,
  memo: SizeMemo | undefined,
): { ask: false; offer: ScrapedOffer } | { ask: true } {
  if (offer.contentAmount != null || parseSizeFromText(offer.name).size) return { ask: false, offer };
  const known = memo?.lookup(offer.name);
  if (known?.known) return { ask: false, offer: withSize(offer, known.size) };
  return { ask: true };
}

/**
 * Fetch + parse every bonusGroup and single-product deal across the given
 * sections, deduped by offer key. Then, per group with a bonus price per
 * product (wantsGroupPrices; about 45 of 150 groups a week), one more request
 * for its products' prices: without them the card said "1 euro korting" and
 * nothing else.
 */
async function fetchSectionOffers(
  sections: UrlMeta[],
  token: string,
  memo?: SizeMemo,
): Promise<Map<string, ScrapedOffer>> {
  const byKey = new Map<string, ScrapedOffer>();
  const toPrice: { key: string; group: BonusGroup }[] = [];
  const segments = new Map<string, SegmentRef>();
  let first = true;
  for (const section of sections) {
    if (!first) await sleep(REQUEST_DELAY_MS);
    first = false;
    try {
      const data = await apiJson<BonusSection>(section.url, token);
      const sectionCategory = sectionCategoryOf(section.url);
      for (const entry of data.bonusGroupOrProducts ?? []) {
        if (entry.product) {
          const key = `product:${entry.product.webshopId ?? entry.product.title}`;
          if (byKey.has(key)) continue;
          const offer = parseBonusProduct(entry.product, sectionCategory);
          if (offer) byKey.set(key, offer);
          const segment = segmentOf(entry.product);
          if (offer && segment) segments.set(key, segment);
          continue;
        }
        const group = entry.bonusGroup;
        if (!group) continue;
        const key = String(group.offerId ?? group.segmentId ?? group.segmentDescription);
        if (byKey.has(key)) continue;
        const offer = parseBonusGroup(group);
        if (!offer) continue;
        byKey.set(key, offer);
        const segment = segmentOf(group);
        if (segment) segments.set(key, segment);
        if (wantsGroupPrices(group)) toPrice.push({ key, group });
      }
    } catch (err) {
      if (process.env.SCRAPE_DEBUG) console.error(`  [ah] section ${section.url}: ${(err as Error).message}`);
    }
  }

  let priced = 0;
  const fetched = new Set<string>();
  for (const { key, group } of toPrice) {
    await sleep(REQUEST_DELAY_MS);
    const products = await fetchGroupProducts(group, token);
    fetched.add(key);
    const prices = groupPrices(group, products);
    const offer = prices ? withGroupPrices(byKey.get(key)!, prices) : byKey.get(key)!;
    // A group without prices still has its products' sizes.
    byKey.set(key, withSize(offer, sizeForName(offer.name, segmentSize(products))));
    if (prices) priced++;
  }
  if (process.env.SCRAPE_DEBUG) console.error(`  [ah] prices for ${priced} of ${toPrice.length} groups`);

  // Pack sizes for the rest, from the memo or one request per deal.
  let asked = 0;
  let fromMemo = 0;
  for (const [key, segment] of segments) {
    if (fetched.has(key)) continue;
    const before = byKey.get(key)!;
    const step = sizeStep(before, memo);
    if (!step.ask) {
      if (before.contentAmount == null && step.offer.contentAmount != null) fromMemo++;
      byKey.set(key, step.offer);
      continue;
    }
    await sleep(REQUEST_DELAY_MS);
    const products = await fetchSegment(segment, token);
    asked++;
    if (!products) continue;
    const offer = byKey.get(key)!;
    const size = sizeForName(offer.name, segmentSize(products));
    memo?.remember(offer.name, size);
    byKey.set(key, withSize(offer, size));
  }
  console.log(`  [ah] pack sizes: ${asked} segments asked, ${fromMemo} sizes from the memo`);
  return byKey;
}

/** Format a Date as a local YYYY-MM-DD (the shape AH's `date=` param expects). */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Swap (or append) the `date=` query param on a section URL. */
function withDate(url: string, date: string): string {
  return /date=\d{4}-\d{2}-\d{2}/.test(url)
    ? url.replace(/date=\d{4}-\d{2}-\d{2}/, `date=${date}`)
    : `${url}${url.includes("?") ? "&" : "?"}date=${date}`;
}

/**
 * Best-effort fetch of NEXT week's bonus, when AH exposes it. AH shows only one
 * period at a time and gates the next behind `nextPeriodVisibleFrom` (a Friday);
 * before then the `date=` param returns nothing, so we don't even try. Once it's
 * visible we re-read metadata for a next-week date and pull its sections, forcing
 * `date=` onto each section URL. Everything is filtered to genuinely future-dated
 * offers (validFrom after the current period ends), so nothing here can duplicate
 * or misdate the current week. Empty until rollover is expected — never faked.
 */
async function fetchUpcomingOffers(
  meta: Metadata,
  token: string,
  now: Date,
  current: Map<string, ScrapedOffer>,
  memo?: SizeMemo,
): Promise<ScrapedOffer[]> {
  const period = meta.periods?.[0];
  const visibleFrom = asDate(period?.nextPeriodVisibleFrom);
  const currentEnd = asDate(period?.bonusEndDate, true);
  if (!visibleFrom || !currentEnd || now < visibleFrom) return [];

  const nextDate = ymd(new Date(currentEnd.getTime() + 12 * 3600_000)); // day after current end
  try {
    await sleep(REQUEST_DELAY_MS);
    const nextMeta = await apiJson<Metadata>(`bonuspage/v3/metadata?date=${nextDate}`, token);
    const sections = nationalSections(nextMeta).map((s) => ({ ...s, url: withDate(s.url, nextDate) }));
    await sleep(REQUEST_DELAY_MS);
    const fetched = await fetchSectionOffers(sections, token, memo);
    const upcoming: ScrapedOffer[] = [];
    for (const [key, offer] of fetched) {
      if (offer.validFrom > currentEnd && !current.has(key)) upcoming.push(offer);
    }
    return upcoming;
  } catch (err) {
    if (process.env.SCRAPE_DEBUG) console.error(`  [ah] upcoming fetch failed: ${(err as Error).message}`);
    return [];
  }
}

async function scrape(ctx?: ScrapeContext): Promise<ScrapedOffer[]> {
  const now = new Date();
  const memo = ctx?.sizeMemo;
  const token = await anonymousToken();
  const meta = await apiJson<Metadata>("bonuspage/v3/metadata", token);

  const current = await fetchSectionOffers(nationalSections(meta), token, memo);
  if (process.env.SCRAPE_DEBUG) console.error(`  [ah] ${current.size} current bonus deals`);

  const upcoming = await fetchUpcomingOffers(meta, token, now, current, memo);
  if (process.env.SCRAPE_DEBUG) console.error(`  [ah] ${upcoming.length} upcoming bonus deals`);

  const offers = [...current.values(), ...upcoming];
  if (offers.length === 0) throw new Error("No Albert Heijn bonus deals found (API may have changed).");
  return offers;
}

export const albertHeijn: Scraper = {
  slug: "ah",
  name: "Albert Heijn",
  logoUrl: "https://logo.clearbit.com/ah.nl",
  scrape,
};
