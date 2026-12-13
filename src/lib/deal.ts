// src/lib/deal.ts
// Reads a store's deal text (Offer.offerText, "2 VOOR 5.00", "1+1 gratis",
// "25% korting") together with the stored sale price, once, into one shape:
// what kind of deal it is, how many items you have to buy for it, and what one
// item then costs. Pure and DB-free (deal.test.ts runs it on real texts).
// persist.ts stores the result on the offer (dealKind, dealMinQuantity,
// itemPrice); the basket optimiser uses costForQuantity.
//
// The stores mean different things by the same text (checked on the offers and
// the stores' own regular prices of 11 December 2026):
//   * A deal for a set of items ("2 voor 5,00", "1+1 gratis", "2+1 gratis",
//     "2e halve prijs"): PLUS, DekaMarkt and Hoogvliet store what the whole set
//     costs (PLUS "2+1 gratis" Pampers 31,98 against 47,97 regular for three;
//     DekaMarkt "2e halve prijs" 3,53 against 4,70 for two). So do AH, Aldi and
//     Jumbo for "2 voor"; they store no price for "1+1 gratis" (a whole range).
//     Gall & Gall stores the price of one bottle ("2 voor 69,-" at 35,99) and
//     puts the deal in the text: see salePriceMeans. For "1+1 gratis" both
//     readings give the same number.
//   * Hoogvliet leaves the price out of the text ("2 voor", salePrice 7 = the
//     set), so the set price comes from the text when it is there.
//   * "25% korting", "2 euro korting": DekaMarkt and Hoogvliet store the price
//     after the discount; AH and Jumbo store none.
//   * "100 GRAM VOOR 1.99", "1,59 per 100 gram": a price per weight, so there is
//     no price per item.
//   * "Op=Op", "BONUS", "NIEUW", "Cadeautip!": labels, not deals.
// Rule of thumb: itemPrice is null whenever it can't be known; nothing here
// guesses a regular price.

/**
 * What a store's sale price means on a deal for a set of items: what the whole
 * set costs ("set"), or the price of one item ("item", Gall & Gall).
 */
export type SalePriceMeans = "set" | "item";
const ONE_ITEM_PRICE_STORES: ReadonlySet<string> = new Set(["gall"]);
/** The SalePriceMeans of a store, by its database slug (Supermarket.slug). */
export const salePriceMeans = (storeSlug: string | null | undefined): SalePriceMeans =>
  storeSlug != null && ONE_ITEM_PRICE_STORES.has(storeSlug) ? "item" : "set";

/** Kept in step with the DealKind enum in prisma/schema.prisma. */
export type DealKind =
  | "price"
  | "multi_buy"
  | "free_items"
  | "half_price"
  | "percent_off"
  | "amount_off"
  | "weight_price"
  | "from_price"
  | "tiered"
  | "label"
  | "unknown";

interface DealBase {
  /** Items to buy to get the deal; 1 when any quantity gets it. */
  minQuantity: number;
  /** What one item costs when buying minQuantity, in euros (unrounded); null when unknown. */
  itemPrice: number | null;
}

/** A deal on a set of minQuantity items. */
interface SetDeal extends DealBase {
  /** What one whole set costs; null when the store gives no price. */
  setPrice: number | null;
  /** One item bought outside a set, when known. */
  shelfPrice: number | null;
}

export type Deal =
  | (DealBase & { kind: "price" | "weight_price" | "from_price" | "tiered" | "label" | "unknown" })
  /** "2 voor 5,00". `textPrice` is the price as written (null for Hoogvliet's "2 voor"). */
  | (SetDeal & { kind: "multi_buy"; textPrice: number | null })
  /** "1+1 gratis", "2e gratis": pay for `pay`, get `free` more. */
  | (SetDeal & { kind: "free_items"; pay: number; free: number })
  /** "2e halve prijs": the `nth` item at half price. */
  | (SetDeal & { kind: "half_price"; nth: number })
  | (DealBase & { kind: "percent_off"; percent: number })
  | (DealBase & { kind: "amount_off"; amountOff: number });

const PRICE = "(\\d+(?:[.,]\\d{1,2})?(?:,-)?)";
const WEIGHT = "\\d+(?:[.,]\\d+)?\\s*(?:gram|gr|g|kilo|kg)";

/** "3.99", "3,99", "69,-" → 3.99 / 69; null when it isn't a positive amount. */
function parsePrice(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/,-$/, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

const one = (
  kind: "price" | "weight_price" | "from_price" | "tiered" | "label" | "unknown",
  itemPrice: number | null,
): Deal => ({ kind, minQuantity: 1, itemPrice });

/**
 * The deal behind an offer's text and stored sale price (euros, null when the
 * store gives none); `means` is the store's salePriceMeans. Never throws; text
 * it can't read is "unknown" and keeps the sale price as the price of one item,
 * as the site did before this module.
 */
export function parseDeal(
  offerText: string | null | undefined,
  salePrice: number | null,
  means: SalePriceMeans = "set",
): Deal {
  const sale = salePrice != null && salePrice > 0 ? salePrice : null;
  const t = (offerText ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return one("price", sale);
  let m: RegExpExecArray | null;

  // "6 blik = 5% korting tot 24 blik = 20% korting", "2 stapelen tot 50%":
  // the discount grows with the quantity; the sale price is one item.
  if (/\d+\s*[a-z]*\s*=\s*\d+(?:[.,]\d+)?\s*%/.test(t) || /stapelen\s+tot\b/.test(t)) return one("tiered", sale);

  // "2 voor 5.00", "2 voor 69,-", "6 stapelen voor 29.99", Hoogvliet "2 voor".
  if ((m = new RegExp(`^(\\d+)\\s*(?:stapelen\\s+)?voor(?:\\s*€?\\s*${PRICE})?$`).exec(t))) {
    const count = Number(m[1]);
    const textPrice = parsePrice(m[2]);
    if (count < 2) return one("price", sale ?? textPrice);
    const setPrice = textPrice ?? (means === "set" ? sale : null);
    // A sale price that isn't the set price is one item ("2 voor 69,-" at 35,99).
    const differs = textPrice != null && sale != null && Math.abs(sale - textPrice) >= 0.005;
    const shelfPrice = means === "item" || differs ? sale : null;
    return { kind: "multi_buy", ...setDeal(count, setPrice, shelfPrice), textPrice };
  }

  // "1+1 gratis", "2 + 1 gratis", "1+2 GRATIS".
  if ((m = /^(\d+)\s*\+\s*(\d+)\s*gratis$/.exec(t))) {
    const pay = Number(m[1]);
    const free = Number(m[2]);
    if (pay >= 1 && free >= 1) return freeItems(pay, free, sale, means);
  }
  // "2e gratis", "3e artikel gratis".
  if ((m = /^(\d+)\s*(?:e|de)\s+(?:artikel\s+)?gratis$/.exec(t)) && Number(m[1]) >= 2) {
    return freeItems(Number(m[1]) - 1, 1, sale, means);
  }

  // "2e halve prijs", "2de artikel halve prijs".
  if ((m = /^(\d+)\s*(?:e|de)\s+(?:artikel\s+)?halve\s+prijs$/.exec(t)) && Number(m[1]) >= 2) {
    const nth = Number(m[1]);
    // A set is nth items for nth − ½ times the price of one.
    const set = sale == null ? null : means === "set" ? sale : sale * (nth - 0.5);
    const shelf = sale == null ? null : means === "set" ? sale / (nth - 0.5) : sale;
    return { kind: "half_price", ...setDeal(nth, set, shelf), nth };
  }
  if (t === "halve prijs") return { kind: "percent_off", minQuantity: 1, itemPrice: sale, percent: 50 };

  // "25% korting", "25%": the stored sale price, if any, is after the discount.
  if ((m = /^(\d+(?:[.,]\d+)?)\s*%\s*(?:korting)?$/.exec(t))) {
    return { kind: "percent_off", minQuantity: 1, itemPrice: sale, percent: Number(m[1].replace(",", ".")) };
  }
  // "2 euro korting", "4,00 korting", "€1 korting".
  if ((m = new RegExp(`^€?\\s*${PRICE}\\s*(?:euro\\s*)?korting$`).exec(t))) {
    const amountOff = parsePrice(m[1]);
    if (amountOff != null) return { kind: "amount_off", minQuantity: 1, itemPrice: sale, amountOff };
  }

  // A price per weight: AH "100 gram voor 1.99", Jumbo "1,59 per 100 gram".
  if (new RegExp(`^${WEIGHT}\\s+voor\\b`).test(t) || new RegExp(`^€?\\s*${PRICE}\\s+per\\s+${WEIGHT}$`).test(t)) {
    return one("weight_price", null);
  }

  // "vanaf 4,99": the lowest price in a range.
  if ((m = new RegExp(`^vanaf\\s*€?\\s*${PRICE}?$`).exec(t))) return one("from_price", sale ?? parsePrice(m[1]));

  // A plain price: "voor 2.99", "per stuk 1,49", "per fles", "per 500 gram",
  // "360 gram 4,99", "12-pack 12,49", "1,5 kilo 3,29", "2.99".
  if (
    (m = new RegExp(`^(?:nu\\s+)?voor\\s*€?\\s*${PRICE}$`).exec(t)) ||
    (m = new RegExp(`^per\\s+[\\p{L}\\d ,.]+?(?:\\s+${PRICE})?$`, "u").exec(t)) ||
    (m = new RegExp(`^\\d+(?:[.,]\\d+)?\\s*(?:-\\s*pack|gram|gr|kilo|kg|liter|ltr|l|ml|cl|stuks?)\\s+€?\\s*${PRICE}$`).exec(t)) ||
    (m = new RegExp(`^€?\\s*${PRICE}$`).exec(t))
  ) {
    return one("price", sale ?? parsePrice(m[1]));
  }

  // Words only ("Op=Op", "BONUS", "Feestfavoriet", "NIEUW Cadeautip!"): a label.
  if (!/\d/.test(t.replace(/op\s*=\s*op/g, ""))) return one("label", sale);

  return one("unknown", sale);
}

function setDeal(size: number, setPrice: number | null, shelfPrice: number | null): SetDeal {
  return { minQuantity: size, itemPrice: setPrice != null ? setPrice / size : null, setPrice, shelfPrice };
}

function freeItems(pay: number, free: number, sale: number | null, means: SalePriceMeans): Deal {
  // A set is pay + free items for the price of `pay`.
  const set = sale == null ? null : means === "set" ? sale : sale * pay;
  const shelf = sale == null ? null : means === "set" ? sale / pay : sale;
  return { kind: "free_items", ...setDeal(pay + free, set, shelf), pay, free };
}

/**
 * What buying at least `quantity` items costs under this deal, in cents, and how
 * many items that gets you: more than asked when a whole set is no dearer than
 * the items alone (one item of "1+1 gratis" gets you two) or when the store
 * gives no price for one item (one item of "2 voor 5,00" is two for 5,00). Null
 * when the deal has no usable price.
 */
export function costForQuantity(deal: Deal, quantity: number): { totalCents: number; received: number } | null {
  const q = Math.max(1, Math.floor(quantity));
  const cents = (euros: number) => Math.round(euros * 100);
  switch (deal.kind) {
    case "multi_buy":
    case "free_items":
    case "half_price": {
      if (deal.setPrice == null) return null;
      const size = deal.minQuantity;
      const set = cents(deal.setPrice);
      const sets = Math.ceil(q / size);
      const roundedUp = { totalCents: sets * set, received: sets * size };
      const rest = q % size;
      if (rest === 0 || deal.shelfPrice == null) return roundedUp;
      // The last few items at the price of one, when that's cheaper than a whole set.
      const exact = { totalCents: (sets - 1) * set + rest * cents(deal.shelfPrice), received: q };
      return exact.totalCents < roundedUp.totalCents ? exact : roundedUp;
    }
    default:
      return deal.itemPrice == null ? null : { totalCents: q * cents(deal.itemPrice), received: q };
  }
}

/** The deal fields persist.ts stores on an Offer (and on a PriceHistory point); null until filled. */
export interface StoredDeal {
  dealKind: DealKind | null;
  dealMinQuantity: number | null;
  /** What one item costs when buying dealMinQuantity, in euros. */
  itemPrice: number | null;
}

/**
 * The price of one item bought alone, or null when the deal has none to compare:
 * a multi-buy ("1+1 gratis", "2 voor 4,99"), a "vanaf" price, a price per weight
 * (no itemPrice) or deal fields that are still empty. Used by cheaper-later.ts
 * and history-note.ts.
 */
export function singleItemPrice(o: StoredDeal): number | null {
  if (o.dealMinQuantity !== 1 || o.dealKind === "from_price") return null;
  return o.itemPrice != null && o.itemPrice > 0 ? o.itemPrice : null;
}
