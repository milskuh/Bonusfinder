// src/lib/queries/basket.ts
// Pure "cheapest basket" optimiser. Given a shopping list and the *active* offers
// for those products (fetched + active-filtered by the thin DB wrapper — this
// module never touches the database), it works out two ways to buy the list:
//
//   * multi-store  — each item at whichever store prices it cheapest, and
//   * single-store — the one store whose total for the items it can price is
//     lowest (with its coverage reported, since it may not carry everything).
//
// Correctness rules that shaped this file:
//   * Money is integer cents throughout — no floating-point euro drift. The
//     wrapper converts Prisma Decimal → cents; display code divides by 100.
//   * An offer with salePrice = null (e.g. "1+1 gratis", "25% korting") has no
//     usable numeric price: it never enters a total. Items with no usable price
//     at *any* store are surfaced in `needsAttention` (with their promo offerText
//     for the UI to translate), never counted as €0 and never dropped.
//   * Stores are derived entirely from the offer data — nothing is hardcoded, so
//     this scales to any number of supermarkets.
//   * Deals are priced as the store sells them (src/lib/deal.ts): "2 voor 5,00"
//     is 5,00 for two, "1+1 gratis" is the price of one for two. A line costs what
//     buying at least its quantity costs, so one item of "2 voor 5,00" is two
//     items for 5,00 (`received` says how many you get). Deals with no usable
//     price ("1+1 gratis" without a price, a price per weight) never enter a total.
//
// Kept database-free and pure so the correctness-critical logic is unit-tested
// without a database (see basket.test.ts), mirroring offer-plan.ts.
import { costForQuantity, parseDeal, salePriceMeans } from "@/lib/deal";

/** A supermarket, as carried on each offer. */
export interface BasketStore {
  slug: string;
  name: string;
  logoUrl: string | null;
}

/** Product display metadata, passed straight through to the result for the UI. */
export interface BasketProduct {
  id: string;
  name: string;
  nameEn: string | null;
  nameBrand?: string | null;
  brand: string | null;
  imageUrl: string | null;
}

/** One line on the shopping list. `quantity` is a positive integer. */
export interface BasketLine {
  productId: string;
  quantity: number;
  product: BasketProduct;
}

/**
 * One active offer for a basket product at a store. `salePriceCents` is null for
 * promos with no single usable price ("1+1 gratis"); `offerText` is the raw promo
 * label, shown (translated) on unpriced items.
 */
export interface BasketOffer {
  productId: string;
  supermarket: BasketStore;
  salePriceCents: number | null;
  offerText: string | null;
}

export interface MultiStoreLine {
  productId: string;
  product: BasketProduct;
  quantity: number;
  supermarket: BasketStore;
  /** lineTotalCents over `received`, rounded: the average price of one item. */
  unitPriceCents: number;
  lineTotalCents: number;
  /** Items you get for lineTotalCents: more than `quantity` when the deal only comes in sets. */
  received: number;
}

export interface StoreLine {
  productId: string;
  product: BasketProduct;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  received: number;
}

/** A single supermarket's plan for the items it can price. */
export interface StorePlan {
  supermarket: BasketStore;
  totalCents: number;
  /** Items this store can price, out of the whole requested list. */
  coverage: { covered: number; total: number };
  lines: StoreLine[];
}

export type NeedsAttentionReason = "no-price" | "no-offer";

export interface NeedsAttentionItem {
  productId: string;
  product: BasketProduct;
  quantity: number;
  /** "no-offer": no active offer anywhere. "no-price": only price-less promos. */
  reason: NeedsAttentionReason;
  /** A representative promo label for "no-price" items (null for "no-offer"). */
  offerText: string | null;
  /** Every store with a price-less promo for this item (empty for "no-offer"). */
  promos: Array<{ supermarket: BasketStore; offerText: string | null }>;
}

export interface OptimizeBasketResult {
  multiStore: {
    lines: MultiStoreLine[];
    totalCents: number;
    /** Number of distinct stores the multi-store plan sends you to. */
    storeCount: number;
  };
  singleStore: {
    /**
     * The store that prices the most items, cheapest total among those (the
     * "single-store cheapest"), or null if none price anything. A store with
     * fewer items never wins on a lower total.
     */
    best: StorePlan | null;
    /** Every store that prices ≥1 item: most items first, then cheapest total. */
    perStore: StorePlan[];
  };
  savings: {
    /**
     * Multi-store total vs the most expensive store that prices every priced
     * item, so both totals buy the same products. Null (and 0 below) when no
     * single store prices them all: a store with fewer items is never compared.
     */
    mostExpensiveStore: BasketStore | null;
    mostExpensiveTotalCents: number;
    /** mostExpensiveTotal − multiStoreTotal (≥ 0). The UI shows it only when > 0. */
    amountCents: number;
    /** Saving as a % of the most expensive single-store total, 1 decimal place. */
    percent: number;
  };
  needsAttention: NeedsAttentionItem[];
  /** Total requested lines. */
  itemCount: number;
  /** Lines with a usable price at ≥ 1 store. */
  pricedItemCount: number;
}

/** Per-store aggregate of one product's offers, for one line's quantity. */
interface StoreAgg {
  store: BasketStore;
  /** The cheapest way to buy at least the line's quantity here, or null. */
  best: { totalCents: number; received: number } | null;
  offerTexts: string[];
}

/** Cheaper total first; at the same total, the one that gets you more. */
const better = (a: { totalCents: number; received: number }, b: { totalCents: number; received: number }) =>
  a.totalCents < b.totalCents || (a.totalCents === b.totalCents && a.received > b.received);

const bySlug = (a: BasketStore, b: BasketStore) => a.slug.localeCompare(b.slug);

/**
 * Compute the cheapest ways to buy `items`, given the already-active `offers` for
 * those products. Pure: no DB, no clock, no network.
 */
export function optimizeBasket(
  items: BasketLine[],
  offers: BasketOffer[],
): OptimizeBasketResult {
  // Index offers by product so each line only scans its own offers.
  const offersByProduct = new Map<string, BasketOffer[]>();
  for (const o of offers) {
    const list = offersByProduct.get(o.productId);
    if (list) list.push(o);
    else offersByProduct.set(o.productId, [o]);
  }

  const multiStoreLines: MultiStoreLine[] = [];
  const needsAttention: NeedsAttentionItem[] = [];
  // Accumulate each store's lines for the single-store plans, keyed by slug.
  const storeAcc = new Map<
    string,
    { store: BasketStore; lines: StoreLine[]; totalCents: number }
  >();
  let pricedItemCount = 0;

  for (const item of items) {
    const productOffers = offersByProduct.get(item.productId) ?? [];

    // Reduce this product's offers to one aggregate per store: the cheapest
    // way to buy the line's quantity, plus any promo labels (for needs-attention).
    const aggByStore = new Map<string, StoreAgg>();
    for (const o of productOffers) {
      let agg = aggByStore.get(o.supermarket.slug);
      if (!agg) {
        agg = { store: o.supermarket, best: null, offerTexts: [] };
        aggByStore.set(o.supermarket.slug, agg);
      }
      const deal = parseDeal(
        o.offerText,
        o.salePriceCents == null ? null : o.salePriceCents / 100,
        salePriceMeans(o.supermarket.slug),
      );
      const cost = costForQuantity(deal, item.quantity);
      if (cost && (agg.best == null || better(cost, agg.best))) agg.best = cost;
      if (o.offerText) agg.offerTexts.push(o.offerText);
    }

    const usable = [...aggByStore.values()].filter(
      (a): a is StoreAgg & { best: NonNullable<StoreAgg["best"]> } => a.best != null,
    );
    const priced = (a: (typeof usable)[number]) => ({
      unitPriceCents: Math.round(a.best.totalCents / a.best.received),
      lineTotalCents: a.best.totalCents,
      received: a.best.received,
    });

    // No usable price anywhere → needs attention (never counted, never dropped).
    if (usable.length === 0) {
      if (productOffers.length === 0) {
        needsAttention.push({
          productId: item.productId,
          product: item.product,
          quantity: item.quantity,
          reason: "no-offer",
          offerText: null,
          promos: [],
        });
      } else {
        const promos = [...aggByStore.values()]
          .sort((a, b) => bySlug(a.store, b.store))
          .map((a) => ({ supermarket: a.store, offerText: a.offerTexts[0] ?? null }));
        const representative = promos.find((p) => p.offerText)?.offerText ?? null;
        needsAttention.push({
          productId: item.productId,
          product: item.product,
          quantity: item.quantity,
          reason: "no-price",
          offerText: representative,
          promos,
        });
      }
      continue;
    }

    pricedItemCount++;

    // Multi-store: the cheapest store for this item (tiebreak: slug ascending).
    const cheapest = usable.reduce((best, a) => {
      if (better(a.best, best.best)) return a;
      if (!better(best.best, a.best) && bySlug(a.store, best.store) < 0) return a;
      return best;
    });
    multiStoreLines.push({
      productId: item.productId,
      product: item.product,
      quantity: item.quantity,
      supermarket: cheapest.store,
      ...priced(cheapest),
    });

    // Single-store: this item contributes to every store that can price it.
    for (const a of usable) {
      let acc = storeAcc.get(a.store.slug);
      if (!acc) {
        acc = { store: a.store, lines: [], totalCents: 0 };
        storeAcc.set(a.store.slug, acc);
      }
      const line = priced(a);
      acc.lines.push({
        productId: item.productId,
        product: item.product,
        quantity: item.quantity,
        ...line,
      });
      acc.totalCents += line.lineTotalCents;
    }
  }

  const multiStoreTotalCents = multiStoreLines.reduce((s, l) => s + l.lineTotalCents, 0);
  const multiStoreSlugs = new Set(multiStoreLines.map((l) => l.supermarket.slug));

  // Store plans: most items covered first, then cheapest total, then slug. A
  // store with fewer items never outranks one with more on a lower total, so
  // perStore[0] is the single-store answer.
  const perStore: StorePlan[] = [...storeAcc.values()]
    .map((p) => ({
      supermarket: p.store,
      totalCents: p.totalCents,
      coverage: { covered: p.lines.length, total: items.length },
      lines: p.lines,
    }))
    .sort(
      (a, b) =>
        b.coverage.covered - a.coverage.covered ||
        a.totalCents - b.totalCents ||
        bySlug(a.supermarket, b.supermarket),
    );

  const best = perStore.length > 0 ? perStore[0] : null;
  // Compare only with stores that price every priced item (same products as the
  // multi-store plan); the priciest of those, slug as tiebreak.
  const complete = perStore.filter((p) => p.coverage.covered === pricedItemCount);
  const mostExpensive = complete.reduce<StorePlan | null>(
    (max, p) =>
      !max || p.totalCents > max.totalCents ||
      (p.totalCents === max.totalCents && bySlug(p.supermarket, max.supermarket) < 0)
        ? p
        : max,
    null,
  );
  const mostExpensiveTotalCents = mostExpensive?.totalCents ?? 0;
  const amountCents = mostExpensive ? mostExpensiveTotalCents - multiStoreTotalCents : 0;
  const percent =
    mostExpensiveTotalCents > 0
      ? Math.round((amountCents / mostExpensiveTotalCents) * 1000) / 10
      : 0;

  return {
    multiStore: {
      lines: multiStoreLines,
      totalCents: multiStoreTotalCents,
      storeCount: multiStoreSlugs.size,
    },
    singleStore: { best, perStore },
    savings: {
      mostExpensiveStore: mostExpensive?.supermarket ?? null,
      mostExpensiveTotalCents,
      amountCents,
      percent,
    },
    needsAttention,
    itemCount: items.length,
    pricedItemCount,
  };
}
