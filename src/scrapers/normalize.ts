// src/scrapers/normalize.ts
// Ingestion pipeline step: turns raw, source-specific price fields into the
// normalized shape the rest of the app relies on. Kept separate from the
// per-source adapters so the discount rules live in exactly one place.
import { parseDeal } from "../lib/deal";

export interface RawPrice {
  /** Lowest sale/offer price in euros (required). */
  salePrice: number;
  /** Normal/"koopprijs" in euros, if the source shows one. */
  originalPrice: number | null;
  /** Raw promo label, e.g. "1+1 gratis", "per kuip 2.99". */
  offerText: string | null;
}

export interface NormalizedPrice {
  salePrice: number;
  originalPrice: number | null;
  discountPercent: number | null;
  offerText: string | null;
}

/**
 * True for multi-buy / bundle deals ("1+1 gratis", "2e halve prijs",
 * "3 voor 5.00", …). For these the price shown isn't a straight per-unit
 * discount, so we must not derive a percentage from it.
 */
export function isMultiBuyOffer(offerText: string | null): boolean {
  // Read by src/lib/deal.ts. Hoogvliet's "2 voor" (no price in the text) stays
  // out: its originalPrice is for the bundle too, so the percentage between the
  // two is real.
  const deal = parseDeal(offerText, null);
  return (
    deal.kind === "free_items" ||
    deal.kind === "half_price" ||
    (deal.kind === "multi_buy" && deal.textPrice != null)
  );
}

/**
 * The percentage a deal text states by itself ("25% korting" → 25, "halve
 * prijs" → 50), or null. For stores that publish a percentage deal without any
 * price (Jumbo): the store states the discount, so nothing is synthesised, the
 * same as AH's structured percentage. Read by src/lib/deal.ts, so a multi-buy
 * ("2e halve prijs") or a tiered text ("6 blik = 5% korting tot …") gives null.
 */
export function statedDiscountPercent(offerText: string | null): number | null {
  const deal = parseDeal(offerText, null);
  if (deal.kind !== "percent_off") return null;
  return deal.percent > 0 && deal.percent < 100 ? deal.percent : null;
}

/**
 * discountPercent = round((originalPrice - salePrice) / originalPrice * 100)
 * when originalPrice > salePrice, otherwise null.
 *
 * For deals without a separate normal price (e.g. "1+1 gratis",
 * "2e halve prijs", "3 voor 5.00") we keep only salePrice + offerText and leave
 * originalPrice/discountPercent empty — even when the source happens to show a
 * strikethrough — because a synthetic percentage would be misleading (the
 * shopper must buy multiple to get it).
 */
export function normalizePrice(raw: RawPrice): NormalizedPrice {
  const { salePrice, offerText } = raw;
  const originalPrice = raw.originalPrice;

  if (!isMultiBuyOffer(offerText) && originalPrice != null && originalPrice > salePrice) {
    const discountPercent = Math.round(((originalPrice - salePrice) / originalPrice) * 100);
    return { salePrice, originalPrice, discountPercent, offerText };
  }

  return { salePrice, originalPrice: null, discountPercent: null, offerText };
}
