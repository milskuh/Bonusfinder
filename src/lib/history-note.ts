// src/lib/history-note.ts
// What this store's own price history says about a deal running now, as one
// line on the card:
//   * "Laagste actieprijs sinds september": no deal on this product at this
//     store was this cheap since then.
//   * "Eerder goedkoper: € 1,79 in oktober": it was on offer here for clearly
//     less before.
// Pure, so the rule is unit-tested without a database (history-note.test.ts);
// getOffers reads the points (PriceHistory, sale prices only) and attaches the
// result to each card.
//
// PriceHistory holds deal prices only: a point on the first sighting of an
// offer and on each price change, never the shelf price between deals. The rule
// leans towards saying nothing, like cheaper-later.ts:
//   * Same product, same store. Today's deal is priced per single item (one
//     item, not a "vanaf" price or a price per weight); see singleItemPrice.
//   * The product has a pack size and a brand (brand, or the brand read from
//     the name). Without them one Product can hold different articles: Aldi's
//     "Pyjama" ran from € 4,99 to € 19,99. Promo labels as names ("OP=OP") are
//     not products.
//   * A point counts only as the price of one item bought alone:
//       - Points written since December 2026 carry their deal: dealMinQuantity
//         1, and not a "vanaf" or per-weight price.
//       - Older points carry no deal, and the stored price of "2 voor 5,00" is
//         the set's 5,00. They count only at TRUSTED_OLD_POINTS stores, where
//         the stored price is one item's on (nearly) every deal. On the offers
//         running on 13 December 2026: Lidl 0 of 115 priced offers were a
//         multi-buy, Dirk 0 of 169, Aldi 7 of 245; Gall & Gall stores one
//         bottle's full price on its "2e halve prijs" deals, never less than
//         one item costs. Elsewhere multi-buys were common (AH 86 of 121
//         priced offers, Jumbo 40 of 83, PLUS 110 of 278), so older points
//         there are left out.
//   * A difference counts from MIN_SAVING and MIN_SHARE of today's price,
//     whichever is more; anything closer says nothing either way.
//   * "Eerder goedkoper" needs one counting point that much below today's
//     price, within LOOKBACK_DAYS. A missing point can't make it wrong.
//   * "Laagste actieprijs" claims that no cheaper deal ran, so it only speaks
//     about a stretch that was fully seen:
//       - Not at AH or Jumbo (NO_POINT_STORES): most of their deals carry no
//         price ("1+1 gratis", "25% korting") and leave no point at all, so a
//         cheaper one could be missing.
//       - The stretch runs back from today's deal and stops at the latest week
//         without any point for this store, a scrape gap (19 October to 1
//         November 2026 had none at all), and at the latest point that doesn't
//         count: a multi-buy can't be ranked against one item's price.
//       - Today's price is clearly below every point in the stretch, and the
//         stretch starts at least MIN_SPAN_DAYS before today's deal.
import { singleItemPrice, type StoredDeal } from "@/lib/deal";
import { isLabelName } from "@/lib/offer-text";
import { isoWeekKey } from "@/scrapers/offer-plan";

/** Smallest difference worth a line on the card, in euros (as cheaper-later.ts)… */
export const MIN_SAVING = 0.1;
/** …and as a share of today's price: 24 cents on a € 20 bottle is not worth a line. */
export const MIN_SHARE = 0.03;
/** How far back a point still counts. */
export const LOOKBACK_DAYS = 365;
/** "Laagste sinds" needs a stretch at least this long. */
export const MIN_SPAN_DAYS = 28;

/** Stores whose deal-less (pre-December 2026) points are one item's price; see above. */
const TRUSTED_OLD_POINTS: ReadonlySet<string> = new Set(["aldi", "lidl", "dirk", "gall"]);
/** Stores whose price-less deals leave no point, so "lowest since" can't be known. */
const NO_POINT_STORES: ReadonlySet<string> = new Set(["ah", "jumbo"]);

const DAY_MS = 864e5;

/** A sale-price point of the same product at the same store; deal fields empty before December 2026. */
export interface HistoryPoint extends StoredDeal {
  /** The stored sale price, in euros. */
  price: number;
  recordedAt: Date;
}

/** What the card shows. Prices as 2-decimal strings, dates as ISO strings. */
export type HistoryNote =
  | { kind: "lowest"; since: string }
  | { kind: "cheaperBefore"; price: string; at: string };

/** A point's price for one item bought alone, or null when it doesn't count (see above). */
function pointPrice(p: HistoryPoint, storeSlug: string): number | null {
  const hasDeal = p.dealKind != null || p.dealMinQuantity != null;
  // With its deal: one item's price, or nothing when that is unknown (a price per weight).
  if (hasDeal) return singleItemPrice(p);
  return TRUSTED_OLD_POINTS.has(storeSlug) && p.price > 0 ? p.price : null;
}

/** The ISO weeks from `from` up to and including `to`'s, oldest first. */
function weeksBetween(from: Date, to: Date): string[] {
  const keys: string[] = [];
  // Seven days at a time from `from` lands once in every week; `to`'s own week
  // can fall after the last step, so it is added when missing.
  for (let t = from.getTime(); t <= to.getTime(); t += 7 * DAY_MS) keys.push(isoWeekKey(new Date(t)));
  const last = isoWeekKey(to);
  if (keys[keys.length - 1] !== last) keys.push(last);
  return keys;
}

/**
 * The note for a deal running now, or null. `points` are this product's
 * sale-price points at this store (any order; points from today's deal on are
 * ignored); `observedWeeks` are the ISO weeks (isoWeekKey) in which this store
 * has any sale-price point.
 */
export function historyNote(
  current: StoredDeal & {
    validFrom: Date;
    supermarketSlug: string;
    product: { name: string; brand: string | null; nameBrand?: string | null; contentAmount: string | null };
  },
  points: HistoryPoint[],
  observedWeeks: ReadonlySet<string>,
  now: Date,
): HistoryNote | null {
  const today = singleItemPrice(current);
  if (today == null || isLabelName(current.product.name)) return null;
  const { brand, nameBrand, contentAmount } = current.product;
  if (!(brand || nameBrand) || !contentAmount) return null;

  const store = current.supermarketSlug;
  const oldest = now.getTime() - LOOKBACK_DAYS * DAY_MS;
  // Newest first, for the "lowest since" walk below.
  const past = points
    .filter((p) => p.recordedAt.getTime() < current.validFrom.getTime() && p.recordedAt.getTime() >= oldest)
    .map((p) => ({ at: p.recordedAt, price: pointPrice(p, store) }))
    .sort((a, b) => b.at.getTime() - a.at.getTime());

  // "Eerder goedkoper": the lowest counting price, if clearly below today's;
  // dated at its latest occurrence.
  let low: { at: Date; price: number } | null = null;
  for (const p of past) {
    if (p.price != null && (!low || p.price < low.price - 1e-9)) low = { at: p.at, price: p.price };
  }
  const minDiff = Math.max(MIN_SAVING, today * MIN_SHARE);
  if (low && low.price <= today - minDiff + 1e-9) {
    return { kind: "cheaperBefore", price: low.price.toFixed(2), at: low.at.toISOString() };
  }

  // "Laagste sinds": the unbroken stretch of counting points before today's
  // deal, back to the first point that doesn't count or the latest scrape gap.
  if (NO_POINT_STORES.has(store)) return null;
  let since: Date | null = null;
  for (const p of past) {
    if (p.price == null) break;
    if (!weeksBetween(p.at, current.validFrom).every((w) => observedWeeks.has(w))) break;
    if (p.price < today + minDiff - 1e-9) return null;
    since = p.at;
  }
  if (!since || current.validFrom.getTime() - since.getTime() < MIN_SPAN_DAYS * DAY_MS) return null;
  return { kind: "lowest", since: since.toISOString() };
}
