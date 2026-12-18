// src/scrapers/sources/jumbo.ts
// Scraper for Jumbo's weekly offers.
//
// jumbo.com/aanbiedingen/nu is a Nuxt (Vue) SSR app. The offer list is not
// fetched by a client-side XHR we can call — it is server-rendered and inlined
// into the page as a Nuxt payload (`<script id="__NUXT_DATA__">`), a JSON array
// in devalue's flat/indexed form. So we do the gentlest thing possible: ONE
// GET of the page, then parse the inlined payload — no headless browser, no
// pagination, no extra requests.
//
// Jumbo is promotion-centric like Albert Heijn: each tile is a promotion whose
// deal lives in a text `tag` ("1+1 gratis", "2 voor 6,00", "voor 1,99",
// "25% korting", …). The overview holds no price at all (no regular price, no
// structured per-unit price; checked again 2026-12-13), so from the overview
// salePrice is set only when the tag is a plain/fixed price ("voor X", "N voor
// P"). A "25% korting" tag is the store's own percentage, so it becomes
// discountPercent, as AH's structured percentage does (statedDiscountPercent in
// normalize.ts).
//
// Each promotion's detail page (its `url`) lists the products in it with their
// regular price and promo price. For deals where that promo price is one item's
// price ("voor X", "25% korting", "1,50 korting") we fetch the page, one at a
// time, and take the prices from it (see addDetailPrices). Multi-buy deals show
// no promo price there, so their pages are not fetched. We never synthesise a
// price: every price is one Jumbo shows for a product.
//
// The pack size comes from the same two places: the tile's subtitle ("Zak 500
// gram") and, on the detail pages we fetch for prices anyway, each product's
// subtitle ("500 G"). No page is fetched for the size alone (jumboPackSize).
//
// robots.txt (verified 2026-07-30, again 2026-12-13): jumbo.com only Disallows
// internal keyword search and login/personal pages — `/aanbiedingen/` and its
// detail pages are allowed, with no crawl delay. One request at a time with a
// realistic desktop UA is well within that.
import { parseDeal } from "../../lib/deal";
import { categorize } from "../categorize";
import { normalizePrice, statedDiscountPercent } from "../normalize";
import { parseSourceSize, sharedSize, type SourceSize } from "../source-size";
import type { ScrapedOffer, Scraper } from "../types";

const ORIGIN = "https://www.jumbo.com";
const OFFERS_URL = `${ORIGIN}/aanbiedingen/nu`;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

// Detail pages: about 125 a run, ~220 KB each over the wire.
const DETAIL_DELAY_MS = 300; // pause between detail pages
const DETAIL_TIMEOUT_MS = 15_000; // per detail page
const DETAIL_BUDGET_MS = 5 * 60_000; // all detail pages together
const DETAIL_MAX_FAILURES_IN_A_ROW = 5;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function httpText(url: string, timeoutMs?: number): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "nl-NL,nl;q=0.9" },
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.text();
}

// --- Nuxt payload parsing (pure, exported for testing) ---------------------

/** The Promotion shape we read out of the Nuxt payload (loosely typed). */
export interface JumboPromotion {
  __typename?: string;
  id?: string;
  uuid?: string;
  title?: string;
  subtitle?: string | null;
  group?: string;
  active?: boolean;
  hidden?: boolean;
  image?: string | null;
  url?: string | null;
  start?: { iso?: string } | null;
  end?: { iso?: string } | null;
  tags?: { text?: string; inverse?: boolean }[];
}

/**
 * Rebuild a value from Nuxt's devalue payload: a flat array in which every
 * object/array field value is an *index* into the array (so shared values are
 * stored once). We resolve those indices back into a normal object graph.
 * Memoised so cycles terminate.
 */
export function unflattenNuxtData(flat: unknown[]): unknown {
  const hydrated = new Array(flat.length);
  const done = new Array(flat.length).fill(false);
  function hydrate(index: unknown): unknown {
    if (typeof index !== "number" || index < 0 || index >= flat.length) return undefined;
    if (done[index]) return hydrated[index];
    done[index] = true;
    const value = flat[index];
    if (value === null || typeof value !== "object") {
      hydrated[index] = value;
      return value;
    }
    if (Array.isArray(value)) {
      const arr: unknown[] = [];
      hydrated[index] = arr;
      for (const el of value) arr.push(hydrate(el));
      return arr;
    }
    const obj: Record<string, unknown> = {};
    hydrated[index] = obj;
    for (const key of Object.keys(value as object)) {
      obj[key] = hydrate((value as Record<string, unknown>)[key]);
    }
    return obj;
  }
  return hydrate(0);
}

/** Extract, parse, and unflatten a Jumbo page's __NUXT_DATA__ payload. */
function readNuxtPayload(html: string): unknown {
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("Jumbo: __NUXT_DATA__ payload not found (page structure changed).");

  let flat: unknown[];
  try {
    flat = JSON.parse(m[1]);
  } catch {
    throw new Error("Jumbo: __NUXT_DATA__ payload was not valid JSON.");
  }
  return unflattenNuxtData(flat);
}

/** Collect the Promotions in the offers page's payload. */
export function parsePromotions(html: string): JumboPromotion[] {
  const root = readNuxtPayload(html);
  const promotions: JumboPromotion[] = [];
  const stack: unknown[] = [root];
  const seen = new Set<unknown>();
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (seen.has(node)) continue;
    seen.add(node);
    if ((node as JumboPromotion).__typename === "Promotion") {
      promotions.push(node as JumboPromotion);
    }
    for (const key of Object.keys(node as object)) stack.push((node as Record<string, unknown>)[key]);
  }
  return promotions;
}

// --- Deal-tag interpretation (pure, exported for testing) ------------------

// Channel/modifier tags carry no price ("Alleen online", "Alleen in de
// slijterij"); the deal is in the other tag.
const CHANNEL_TAG = /^alleen\b/i;

/** The single promo tag from a tile's tags, skipping channel modifiers. */
export function pickPromoTag(tags: { text?: string }[] | undefined | null): string | null {
  for (const t of tags ?? []) {
    const text = t?.text?.trim();
    if (text && !CHANNEL_TAG.test(text)) return text;
  }
  return null;
}

/** Dutch money string → number ("6,00" → 6, "13,99" → 13.99), or null. */
function toEuro(s: string): number | null {
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * The single euro sale price a Jumbo tag implies, or null when it has none.
 * - "voor 1,99" / "Voor 0,89"      → the fixed price.
 * - "2 voor 6,00" / "4 voor 10,00" → the bundle price (matches AH's X-for-Y).
 * - "1+1 gratis", "25% korting", "1,00 korting", "2e halve prijs" → null: no
 *   single price, so the deal rides on offerText (never fabricate one).
 */
export function parseJumboPrice(tag: string | null): number | null {
  if (!tag) return null;
  const s = tag.trim();
  let m = s.match(/^voor\s+€?\s*([\d.,]+)$/i);
  if (m) return toEuro(m[1]);
  m = s.match(/^\d+\s+voor\s+€?\s*([\d.,]+)$/i);
  if (m) return toEuro(m[1]);
  return null;
}

// A deal that needs a minimum spend: "Kies bij aankoop vanaf 50 euro bij je
// online boodschappen één spel naar keuze met 50% korting" (13 December 2026).
const MINIMUM_SPEND = /\b(?:aankoop|besteding|bestelling)\s+(?:vanaf|van\s+minimaal|boven)\s+€?\s*\d/i;

/**
 * The discount percentage a Jumbo tile states ("25% korting" → 25), or null.
 * Null when the subtitle makes it depend on a minimum spend: the percentage is
 * then not off this product's own price, and it would top the discount sort,
 * "Beste deal" and the store page's "grootste korting".
 */
export function jumboDiscountPercent(tag: string | null, subtitle?: string | null): number | null {
  const percent = statedDiscountPercent(tag);
  if (percent == null) return null;
  return subtitle && MINIMUM_SPEND.test(subtitle) ? null : percent;
}

/** ISO string → Date, or null if absent/invalid. */
function isoToDate(iso: string | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

/** Turn a "/aanbiedingen/slug/id" url into category hint words. */
const deslug = (url: string | null | undefined): string =>
  (url ?? "").replace(/[^a-z0-9]+/gi, " ").trim();

/**
 * Map one Jumbo promotion to a ScrapedOffer, or null when it isn't a usable
 * weekly deal (no title, inactive/hidden, season-long, or no priceable tag).
 */
export function promotionToOffer(promo: JumboPromotion, today = new Date()): ScrapedOffer | null {
  const name = promo.title?.trim();
  if (!name) return null;
  if (promo.active === false || promo.hidden === true) return null;
  // "Seizoen" tiles are season-long marketing banners (valid for months), not a
  // weekly deal — keep them out of a weekly-offers feed.
  if (promo.group === "Seizoen") return null;

  const promoTag = pickPromoTag(promo.tags);
  if (!promoTag) return null; // a tile with no actual deal (e.g. info only)

  const salePrice = parseJumboPrice(promoTag);
  const validFrom = isoToDate(promo.start?.iso) ?? today;
  const validUntil = isoToDate(promo.end?.iso) ?? new Date(today.getTime() + 7 * 864e5);
  const deepLink = promo.url ? new URL(promo.url, ORIGIN).toString() : null;
  const category = categorize(name, [promo.subtitle, deslug(promo.url)]);
  const size = jumboPackSize(promo.subtitle);

  return {
    name,
    brand: null,
    category,
    subcategory: null, // Jumbo's overview has no product department label
    // Jumbo's promotion `group` is only "Week"/"Seizoen": no category label to store.
    storeCategory: null,
    description: promo.subtitle?.replace(/\s+/g, " ").trim() || null,
    imageUrl: promo.image ?? null,
    deepLink,
    salePrice,
    originalPrice: null, // the overview has none; see withDetailPrices
    discountPercent: jumboDiscountPercent(promoTag, promo.subtitle),
    offerText: promoTag,
    contentAmount: size?.contentAmount ?? null,
    contentUnit: size?.contentUnit ?? null,
    validFrom,
    validUntil,
  };
}

// --- Pack size (pure, exported for testing) ---------------------------------

/**
 * The pack size Jumbo states for a promotion, read from the tile's subtitle
 * ("Zak 500 gram", "Tray blikken á 24x250ml"; jumboTileSize) and, when its
 * detail page is fetched anyway (for prices), from every listed product's
 * subtitle ("500 G", "4 x 6 x 330 ml"; parseSourceSize). The rule: every size
 * Jumbo shows for the deal must agree.
 * - Only the tile: its size, or null.
 * - With the product list: the tile's size, else the one size every listed
 *   product has (in stock or not: the deal covers them all; sharedSize). Any
 *   product with another size makes it null (Stegeman droge worst: 120 to
 *   225 g). A product without a size label does not contradict the tile.
 * Never read from a product name, and never a guess: a wrong size puts a deal
 * on the wrong product (product-match.ts).
 */
export function jumboPackSize(
  subtitle: string | null | undefined,
  products?: readonly JumboDetailProduct[] | null,
): SourceSize | null {
  const tile = jumboTileSize(subtitle);
  if (!products || products.length === 0) return tile;
  const listed = products.map((p) => parseSourceSize(p.subtitle));
  const size = tile ?? sharedSize(listed);
  if (!size) return null;
  return listed.every((s) => s == null || sharedSize([s, size]) != null) ? size : null;
}

// How a Jumbo tile states the size of the whole deal, on a line of its own: a
// pack word or two (or none), then the size, then at most "per <pack>": "Zak
// 500 gram", "Alle flessen à 750 ml, per fles", "Tray blikken á 24x250ml",
// "Verpakking 10x 20 stuks", "24 x 33 cl". A size inside a list of products
// names one of them: "Lay's chips 300 gram, Lay's Sensations, … of Doritos
// snackboxen", "Krat, set à 6 flesjes of blikjes of los blik à 50 cl" (both 18
// December 2026). "Tray met 24 blikken à 33cl" is no single can either.
const TILE_SIZE_LINE =
  /^(?:(?:alle\s+)?[a-z]+(?:\s+[a-z]+)?\s+(?:[àá]\s+)?)?\d[\d.,]*(?:\s*[x×]\s*\d[\d.,]*)*\s*[a-z]+(?:,\s*per\s+[a-z]+)?$/i;

/**
 * The size a tile's subtitle states for the whole deal (parseSourceSize), or
 * null when the line that holds it is not in the shape above. Subtitles put
 * lines apart with "<br />".
 */
export function jumboTileSize(subtitle: string | null | undefined): SourceSize | null {
  const size = parseSourceSize(subtitle?.replace(/<br\s*\/?>/gi, "\n"));
  if (!size) return null;
  const lines = (subtitle ?? "").normalize("NFKC").split(/<br\s*\/?>/i).map((l) => l.replace(/\s+/g, " ").trim());
  return lines.every((l) => parseSourceSize(l) == null || TILE_SIZE_LINE.test(l)) ? size : null;
}

/** The offer with the pack size its tile and detail page agree on. */
export function withDetailSize(
  offer: ScrapedOffer,
  promo: JumboPromotion,
  products: readonly JumboDetailProduct[],
): ScrapedOffer {
  const size = jumboPackSize(promo.subtitle, products);
  return { ...offer, contentAmount: size?.contentAmount ?? null, contentUnit: size?.contentUnit ?? null };
}

// --- Promotion detail pages: prices (pure parts exported for testing) -------

/** A product on a promotion's detail page, as far as we read it. Prices in cents. */
export interface JumboDetailProduct {
  sku?: string;
  title?: string;
  /** The product's size label: "500 G", "1.5 L", "24 x 250 ml", or null. */
  subtitle?: string | null;
  availability?: { isAvailable?: boolean } | null;
  price?: { price?: number | null; promoPrice?: number | null } | null;
}

/**
 * The products a promotion's detail page lists (`promotion-products:<id>` in its
 * payload), or null when the page holds no such list.
 */
export function parsePromotionProducts(html: string, promotionId: string): JumboDetailProduct[] | null {
  const key = `promotion-products:${promotionId}`;
  const stack: unknown[] = [readNuxtPayload(html)];
  const seen = new Set<unknown>();
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object" || seen.has(node)) continue;
    seen.add(node);
    const entry = (node as Record<string, unknown>)[key] as { products?: unknown } | undefined;
    if (entry && typeof entry === "object") {
      return Array.isArray(entry.products)
        ? entry.products.filter((p): p is JumboDetailProduct => p != null && typeof p === "object")
        : null;
    }
    for (const k of Object.keys(node as object)) stack.push((node as Record<string, unknown>)[k]);
  }
  return null;
}

type PromoPriceCheck = (regularCents: number, promoCents: number) => boolean;

/**
 * For a tag whose detail page shows one item's deal price, a check that a
 * product's promo price is this deal's; null for every other deal:
 * - "voor 1,99": the promo price is 1,99.
 * - "25% korting": 25% off the regular price, to the cent (Jumbo rounds down).
 * - "1,50 korting": 1,50 off the regular price.
 * Multi-buy deals ("1+1 gratis", "2 voor 5,00", "2e halve prijs") show no promo
 * price there; a "vanaf" or per-weight price is no one item's price.
 * The check matters: a product can also be in another promotion, and its promo
 * price can then be that one's.
 */
export function promoPriceCheck(tag: string | null): PromoPriceCheck | null {
  const deal = parseDeal(tag, null);
  if (deal.kind === "price" && deal.itemPrice != null) {
    const cents = Math.round(deal.itemPrice * 100);
    return (_regular, promo) => promo === cents;
  }
  if (deal.kind === "percent_off") {
    const keep = (100 - deal.percent) / 100;
    return (regular, promo) => Math.abs(promo - regular * keep) <= 1;
  }
  if (deal.kind === "amount_off") {
    const off = Math.round(deal.amountOff * 100);
    return (regular, promo) => promo === regular - off;
  }
  return null;
}

// "Alleen in de slijterij": the detail page lists no products (13 December 2026).
const LIQUOR_STORE_TAG = /^alleen in de slijterij$/i;

/**
 * True when a promotion's detail page can give its prices: a deal with one
 * item's promo price (promoPriceCheck), not sold only in the liquor store, and
 * no minimum-spend deal (that promo price needs the spend; the tile keeps its
 * text only, as in jumboDiscountPercent).
 */
export function wantsDetailPrices(promo: JumboPromotion): boolean {
  if (!promo.id || !promo.url) return false;
  if (promo.tags?.some((t) => LIQUOR_STORE_TAG.test(t?.text?.trim() ?? ""))) return false;
  if (promo.subtitle && MINIMUM_SPEND.test(promo.subtitle)) return false;
  return promoPriceCheck(pickPromoTag(promo.tags)) != null;
}

/** Sale and regular price of one product, in euros. */
export interface DetailPrices {
  salePrice: number;
  originalPrice: number;
}

/**
 * The prices to show for a promotion, from the products on its detail page: of
 * the products in stock whose promo price is this deal's, the one with the
 * lowest promo price ("salePrice: the lowest for a range") with its own regular
 * price; on a tie the lowest regular price, so the discount is never
 * overstated. Null when no product qualifies. Placeholders Jumbo lists for
 * missing products ("__MISSING_PRODUCT__", 2 cents) are never in stock.
 */
export function pickDetailPrices(tag: string | null, products: JumboDetailProduct[]): DetailPrices | null {
  const check = promoPriceCheck(tag);
  if (!check) return null;
  let best: { regular: number; promo: number } | null = null;
  for (const product of products) {
    if (product.availability?.isAvailable !== true) continue;
    const regular = cents(product.price?.price);
    const promo = cents(product.price?.promoPrice);
    if (regular == null || promo == null || promo >= regular || !check(regular, promo)) continue;
    if (!best || promo < best.promo || (promo === best.promo && regular < best.regular)) {
      best = { regular, promo };
    }
  }
  return best && { salePrice: best.promo / 100, originalPrice: best.regular / 100 };
}

/** A positive whole number of cents, or null. */
const cents = (n: number | null | undefined): number | null =>
  typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;

/**
 * The offer with a detail page's prices. A fixed price or euro-off gets its
 * percentage from the two prices (normalizePrice); a "25% korting" tile keeps
 * Jumbo's own percentage.
 */
export function withDetailPrices(offer: ScrapedOffer, prices: DetailPrices): ScrapedOffer {
  const norm = normalizePrice({ ...prices, offerText: offer.offerText });
  return {
    ...offer,
    salePrice: norm.salePrice,
    originalPrice: norm.originalPrice,
    discountPercent: offer.discountPercent ?? norm.discountPercent,
  };
}

export interface DetailPriceRun {
  offers: ScrapedOffer[];
  /** Promotions whose detail page can give prices. */
  wanted: number;
  /** Detail pages that gave prices. */
  priced: number;
  /** Detail pages that failed to load or had no product list. */
  failed: number;
  /** Wanted pages not fetched: too many failures in a row, or out of time. */
  skipped: number;
}

/**
 * Fetch the detail page of each promotion that can give prices, one at a time,
 * and fill in its offer's prices. A page that fails leaves its offer as the
 * overview made it. After DETAIL_MAX_FAILURES_IN_A_ROW failures in a row, or
 * past the time budget, the rest is left as well: detail pages never fail the
 * Jumbo scrape.
 */
export async function addDetailPrices(
  entries: { promo: JumboPromotion; offer: ScrapedOffer }[],
  fetchPage: (url: string) => Promise<string> = (url) => httpText(url, DETAIL_TIMEOUT_MS),
  { delayMs = DETAIL_DELAY_MS, budgetMs = DETAIL_BUDGET_MS } = {},
): Promise<DetailPriceRun> {
  const deadline = Date.now() + budgetMs;
  const run: DetailPriceRun = { offers: [], wanted: 0, priced: 0, failed: 0, skipped: 0 };
  let failuresInARow = 0;
  let fetched = 0;

  for (const { promo, offer } of entries) {
    const { id, url } = promo;
    if (!id || !url || !wantsDetailPrices(promo)) {
      run.offers.push(offer);
      continue;
    }
    run.wanted++;
    if (failuresInARow >= DETAIL_MAX_FAILURES_IN_A_ROW || Date.now() > deadline) {
      run.skipped++;
      run.offers.push(offer);
      continue;
    }
    if (fetched++ > 0) await sleep(delayMs);
    let products: JumboDetailProduct[] | null = null;
    try {
      products = parsePromotionProducts(await fetchPage(new URL(url, ORIGIN).toString()), id);
    } catch (err) {
      if (process.env.SCRAPE_DEBUG) console.error(`  [jumbo] detail ${id}: ${(err as Error).message}`);
    }
    if (products == null) {
      run.failed++;
      failuresInARow++;
      run.offers.push(offer);
      continue;
    }
    failuresInARow = 0;
    const sized = withDetailSize(offer, promo, products);
    const prices = pickDetailPrices(offer.offerText, products);
    if (prices) run.priced++;
    run.offers.push(prices ? withDetailPrices(sized, prices) : sized);
  }
  return run;
}

// --- Orchestration ----------------------------------------------------------

async function scrape(): Promise<ScrapedOffer[]> {
  const html = await httpText(OFFERS_URL);
  const promotions = parsePromotions(html);
  if (process.env.SCRAPE_DEBUG) console.error(`  [jumbo] ${promotions.length} promotions in payload`);

  const today = new Date();
  const byKey = new Map<string, { promo: JumboPromotion; offer: ScrapedOffer }>();
  for (const promo of promotions) {
    const offer = promotionToOffer(promo, today);
    if (!offer) continue;
    const key = promo.id ?? promo.uuid ?? offer.name;
    if (!byKey.has(key)) byKey.set(key, { promo, offer });
  }

  if (process.env.SCRAPE_DEBUG) console.error(`  [jumbo] ${byKey.size} weekly offers`);
  if (byKey.size === 0) {
    throw new Error("No Jumbo weekly offers found (page structure may have changed).");
  }

  const run = await addDetailPrices([...byKey.values()]);
  console.error(
    `  [jumbo] prices from ${run.priced} of ${run.wanted} detail pages` +
      (run.failed || run.skipped ? ` (${run.failed} failed, ${run.skipped} not fetched)` : ""),
  );
  return run.offers;
}

export const jumbo: Scraper = {
  slug: "jumbo",
  name: "Jumbo",
  logoUrl: "https://logo.clearbit.com/jumbo.com",
  scrape,
};
