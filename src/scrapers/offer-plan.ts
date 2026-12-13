// src/scrapers/offer-plan.ts
// Pure planning for how a fresh scrape maps onto the offers already in the DB.
// Kept database-free so the ingestion rule can be unit-tested without a database
// (see offer-plan.test.ts). persist.ts executes the plan this returns.
//
// Matching is scoped per (ISO week of validFrom, product): a re-scrape of one
// week only ever touches that week's rows. This lets a next-week ad — which some
// sources (e.g. Hoogvliet) publish days before it starts — coexist with the
// still-running current week instead of overwriting it.
//
// Within a week the rule is: a supermarket's offers are never removed by a
// re-scrape.
//   * An offer still present in the ad     -> updated in place (same row).
//   * An offer new to the ad               -> inserted.
//   * An offer no longer in the ad but not
//     yet past its validUntil              -> left untouched (kept until it expires).
// Removing past-date offers is a separate step in persist.ts; this planner never
// deletes anything. That is what "only remove discounts when past the date" means.
import type { DealKind } from "../lib/deal";

/** An offer already in the DB that is still within its validity window. */
export interface ExistingOffer {
  id: string;
  productId: string;
  /** Current sale price in euros, or null for price-less promos ("1+1 gratis"). */
  salePrice: number | null;
  /** The store's own "was" price stored on the row, or null when it showed none. */
  originalPrice: number | null;
  /** Start of the validity window — offers are matched within the same ISO week. */
  validFrom: Date;
}

/** The stored fields of one offer, already normalised (rounded) by persist.ts. */
export interface OfferData {
  salePrice: number | null;
  originalPrice: number | null;
  discountPercent: number | null;
  offerText: string | null;
  pricePerUnit: number | null;
  pricePerUnitOf: string | null;
  /** The store's own category label or path, as sent (categorisation evidence). */
  storeCategory: string | null;
  /** This store's own page for the offer, or null when the store sends none. */
  url: string | null;
  /** The deal behind offerText, read by src/lib/deal.ts. */
  dealKind: DealKind | null;
  dealMinQuantity: number | null;
  /** One item's price when buying dealMinQuantity; null when unknown. */
  itemPrice: number | null;
  validFrom: Date;
  validUntil: Date;
}

/**
 * A sale-price point for PriceHistory, with the deal it was the price of: the
 * stored sale price of "2 voor 5,00" is the set's 5,00, not one item's.
 */
export interface HistoryPoint {
  productId: string;
  price: number;
  dealKind: DealKind | null;
  dealMinQuantity: number | null;
  itemPrice: number | null;
}

/** One freshly scraped offer, resolved to its product, ready to write. */
export interface OfferWrite {
  productId: string;
  data: OfferData;
}

export interface OfferPlan {
  /** Existing rows to update in place (product still on offer). */
  updates: { id: string; data: OfferData }[];
  /** Brand-new offers to insert. */
  creates: OfferWrite[];
  /** Price points to append to PriceHistory: first sighting or a changed price. */
  history: HistoryPoint[];
  /**
   * Regular-price points (PriceHistory.isOffer = false), on the same rule: first
   * sighting or a changed price. Taken only from the "was" price the store itself
   * shows next to the deal (Offer.originalPrice, never computed), so stores that
   * show none (AH, and Jumbo where its promotion page gives no price) add nothing
   * here.
   */
  regular: { productId: string; price: number }[];
}

// Prices are 2-decimal euros; treat anything within half a cent as unchanged.
const PRICE_EPSILON = 0.005;

// The calendar the weekly ads run on. Week keys are taken from the Dutch date,
// never the machine's: the nightly scrape runs in UTC on GitHub Actions, a manual
// one in Dutch time at home, and both must give the same key for the same offer.
const AD_TIME_ZONE = "Europe/Amsterdam";
const adDayParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: AD_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * ISO-8601 week key ("2026-W32") for a date, taken from its calendar day in
 * Dutch time. Two offers whose validity starts in the same ISO week belong to the
 * same weekly ad; used to scope offer matching so re-scraping one week can't
 * clobber another.
 *
 * Dutch, not machine-local: an ad that starts at Monday 00:00 in the Netherlands
 * is Sunday 23:00 UTC (22:00 in summer). Read in UTC that is still the previous
 * ISO week, so an offer stored with Dutch midnight and the same offer stored with
 * UTC midnight got different keys, and the re-scrape inserted a second row
 * instead of updating the first (duplicate Albert Heijn offers, December 2026).
 */
export function isoWeekKey(date: Date): string {
  const parts = Object.fromEntries(adDayParts.formatToParts(date).map((p) => [p.type, p.value]));
  // The Dutch calendar day as a UTC date, so the arithmetic below has no DST or
  // machine-timezone shifts in it.
  const d = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
  // Shift to the Thursday of this ISO week, the day that decides which ISO
  // year/week the whole week belongs to (Mon=0 … Sun=6).
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const isoYear = d.getUTCFullYear();
  // The Thursday of ISO week 1 is the Thursday in the week containing Jan 4.
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 864e5));
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

/**
 * Decide, for one supermarket, which scraped offers update an existing row and
 * which are new — matching within the same (ISO week of validFrom, product). A
 * product can (rarely) carry several concurrent offers in a week, so existing
 * rows are held in a per-(week,product) queue and consumed one-to-one; anything
 * left in the queue is simply not touched (it stays until it expires). Scoping by
 * week means an early-published next-week ad and the current week never collide.
 *
 * `now` gates PriceHistory: a future-dated offer (validFrom > now, i.e. next
 * week's ad scraped early) is not an observed price yet, so it never contributes
 * a history point — that would pollute the "is this deal actually cheap" chart.
 */
export function buildOfferPlan(
  existing: ExistingOffer[],
  writes: OfferWrite[],
  now: Date,
): OfferPlan {
  const key = (productId: string, validFrom: Date) => `${isoWeekKey(validFrom)}::${productId}`;

  const pool = new Map<string, ExistingOffer[]>();
  for (const e of existing) {
    const k = key(e.productId, e.validFrom);
    const list = pool.get(k);
    if (list) list.push(e);
    else pool.set(k, [e]);
  }

  const updates: OfferPlan["updates"] = [];
  const creates: OfferWrite[] = [];
  const history: OfferPlan["history"] = [];
  const regular: OfferPlan["regular"] = [];

  for (const write of writes) {
    const match = pool.get(key(write.productId, write.data.validFrom))?.shift();
    const price = write.data.salePrice;
    const was = write.data.originalPrice;
    // Only record history for offers whose window has actually started.
    const observed = write.data.validFrom.getTime() <= now.getTime();
    if (match) updates.push({ id: match.id, data: write.data });
    else creates.push(write);
    if (!observed) continue;
    // A new row has nothing stored to compare with, so any known price counts.
    if (price != null && (!match || differs(match.salePrice, price))) {
      const { dealKind, dealMinQuantity, itemPrice } = write.data;
      history.push({ productId: write.productId, price, dealKind, dealMinQuantity, itemPrice });
    }
    if (was != null && (!match || differs(match.originalPrice, was))) {
      regular.push({ productId: write.productId, price: was });
    }
  }

  return { updates, creates, history, regular };
}

/** True when nothing was stored, or the stored price is at least half a cent away. */
function differs(stored: number | null, next: number): boolean {
  return stored == null || Math.abs(stored - next) >= PRICE_EPSILON;
}
