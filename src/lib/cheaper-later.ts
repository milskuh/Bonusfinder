// src/lib/cheaper-later.ts
// "Cheaper soon": for an offer running now, the same product's cheapest offer
// that has not started yet, when that one is clearly cheaper. Shown on the
// deal card ("Goedkoper vanaf 14 dec: € 1,99 bij Jumbo"). Pure, so the rule is
// unit-tested without a database (cheaper-later.test.ts); getOffers reads the
// later offers and attaches the result to each card.
//
// Only confirmed offers count (published folders, never a prediction), and the
// rule leans towards saying nothing:
//   * Both offers are priced per single item: the deal read at scrape time
//     (src/lib/deal.ts, stored on Offer) needs one item. A multi-buy ("1+1
//     gratis", "2 voor € 4,99", Hoogvliet's bare "2 voor") is never compared,
//     and neither is a price per weight or a "vanaf" price. An offer whose deal
//     fields are still empty is skipped.
//   * The same Product (product-match.ts).
//   * At another store the product also needs a pack size and a brand (brand,
//     or the brand read from the name): without a pack size "Coca-Cola" is a
//     1.5 l bottle at one store and a 6-pack at the next, and a brandless
//     "Kipfilet" can be a different article at each store. On 11 December 2026
//     brand was empty for every AH and PLUS offer, so nameBrand counts too.
//   * Gall & Gall, a drinks shop, is only compared with itself, never with a
//     supermarket (CLAUDE.md).
//   * Promo labels as product names ("OP=OP") are not products.
//   * The saving is at least MIN_SAVING.
// The card names the start date, not "next week": Lidl's Thursday deals start
// later this same week.
import type { DealKind } from "@/lib/deal";
import { isLabelName } from "@/lib/offer-text";
import { storeByDbSlug } from "@/lib/seo";

const isDrinksShop = (slug: string) => storeByDbSlug(slug)?.drinksShop === true;

/** Smallest saving worth a line on the card, in euros. */
export const MIN_SAVING = 0.1;

/** The deal fields persist.ts stores on an offer; null until they are filled. */
export interface PricedOffer {
  dealKind: DealKind | null;
  dealMinQuantity: number | null;
  /** What one item costs when buying dealMinQuantity, in euros. */
  itemPrice: number | null;
}

/** An offer of the same product that has not started yet. */
export interface LaterOffer extends PricedOffer {
  validFrom: Date;
  supermarket: { slug: string; name: string };
}

/** What the card shows. Price as a 2-decimal string, like the feed's other prices. */
export interface CheaperLater {
  price: string;
  /** ISO start of the cheaper offer. */
  validFrom: string;
  supermarket: { slug: string; name: string };
}

/** The offer's price for one item bought alone, or null when it has none to compare. */
function singleItemPrice(o: PricedOffer): number | null {
  if (o.dealMinQuantity !== 1 || o.dealKind === "from_price") return null;
  return o.itemPrice != null && o.itemPrice > 0 ? o.itemPrice : null;
}

/**
 * The cheapest of `later` (offers of the same product that have not started)
 * that beats the current offer by at least MIN_SAVING; ties go to the earliest
 * start. Null when none does or the current offer can't be compared.
 */
export function cheaperLater(
  current: PricedOffer & {
    supermarketSlug: string;
    product: { name: string; brand: string | null; nameBrand?: string | null; contentAmount: string | null };
  },
  later: LaterOffer[],
): CheaperLater | null {
  const now = singleItemPrice(current);
  if (now == null || isLabelName(current.product.name)) return null;
  const { brand, nameBrand, contentAmount } = current.product;
  const sameArticleEverywhere = Boolean((brand || nameBrand) && contentAmount);
  let best: { offer: LaterOffer; price: number } | null = null;
  for (const offer of later) {
    const price = singleItemPrice(offer);
    if (price == null || now - price < MIN_SAVING - 1e-9) continue;
    if (offer.supermarket.slug !== current.supermarketSlug) {
      if (!sameArticleEverywhere) continue;
      if (isDrinksShop(offer.supermarket.slug) || isDrinksShop(current.supermarketSlug)) continue;
    }
    if (
      !best ||
      price < best.price ||
      (price === best.price && offer.validFrom.getTime() < best.offer.validFrom.getTime())
    ) {
      best = { offer, price };
    }
  }
  if (!best) return null;
  return {
    price: best.price.toFixed(2),
    validFrom: best.offer.validFrom.toISOString(),
    supermarket: best.offer.supermarket,
  };
}
