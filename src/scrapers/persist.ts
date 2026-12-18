// src/scrapers/persist.ts
// Writes a scraper's `ScrapedOffer[]` into the database. Kept separate from the
// scrapers themselves so every source shares one consistent strategy:
//
//   * Supermarket  — upserted by slug.
//   * Product      — matched by a normalised key (productMatchKey) that folds away
//                    label noise across stores (diacritics, punctuation, word
//                    order, pack size), so the same article at different
//                    supermarkets collapses to one Product; created on first
//                    sight, else refreshed. (Matching lives in product-match.ts.)
//                    A running deal whose pack size changed keeps its product
//                    (size-change.ts).
//   * Offer        — updated in place, never wiped by a re-scrape, and matched
//                    per (supermarket, ISO week of validFrom) so scraping one week
//                    can't disturb another. This lets an early-published next-week
//                    ad coexist with the current week. New offers are inserted;
//                    offers that dropped out of the ad but are still within their
//                    validity window are left alone; an offer is only ever deleted
//                    once it is past its `validUntil`. (Matching lives in
//                    offer-plan.ts.)
//   * DealArchive  — a past-date offer is copied here, in the same transaction
//                    that deletes it, so ended offers are kept (deal-archive.ts).
//   * PriceHistory — a row is appended on first sighting or a price change, so the
//                    price chart keeps a trail without piling up identical points
//                    on every (e.g. daily) run. A sale point keeps the offer's
//                    deal (kind, minimum quantity, item price), so a set price
//                    is never read as one item's (history-note.ts).
//
// Only what changed is written: a product or running offer the scrape sends
// with the values it already has is left alone (write-diff.ts), which is most
// of every run.
import { CategorySource } from "@prisma/client";
import { db } from "../lib/db";
import { parseDeal, salePriceMeans } from "../lib/deal";
import { packSizes } from "../lib/pack-sizes";
import { buildOfferPlan, type HistoryPoint, type OfferWrite } from "./offer-plan";
import { productMatchKey } from "./product-match";
import { dealKey, matchSizeChanges } from "./size-change";
import { redecide, writeDecisions } from "./redecide";
import { changedFields } from "./write-diff";
import { ARCHIVED_OFFER_FIELDS, archiveRows } from "./deal-archive";
import { resolveImages } from "./image-check";
import type { ScrapedOffer, Scraper } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;
// Half a cent rounds up even when the float lands just under it: 2,99 / 2 is
// 1.4949999… in binary, and is 1,50 on the card.
const roundCents = (n: number) => Math.round(n * 100 + 1e-6) / 100;

// Only persist http(s) links. Deep-links and image URLs are third-party data
// scraped from supermarket sites; a `javascript:`/`data:` URL stored here would
// become a stored-XSS `href`/`src` in the UI (see offer-card.tsx). Anything that
// isn't a parseable http(s) URL collapses to null.
const safeHttpUrl = (u: string | null | undefined): string | null => {
  if (!u) return null;
  try {
    const { protocol } = new URL(u);
    return protocol === "https:" || protocol === "http:" ? u : null;
  } catch {
    return null;
  }
};

export interface PersistResult {
  supermarket: string;
  /** New products created this run. */
  products: number;
  /** Deals whose pack size changed, kept on their existing product (size-change.ts). */
  resized: number;
  /** Offers written (created + updated). */
  offers: number;
  /** Offers inserted for the first time. */
  created: number;
  /** Existing active offers refreshed in place (only those that changed). */
  updated: number;
  /** Existing active offers the scrape sent with the values they already had. */
  unchanged: number;
  /** Of the updated offers, those whose deal moved to another product (offer-plan.ts). */
  moved: number;
  /** Offers whose own photo link was dead (404), so a fallback or nothing was stored. */
  deadImages: number;
  /** Offers that got a fallback photo instead of their own (image-check.ts). */
  imageFallbacks: number;
  /** Past-date offers removed. */
  expired: number;
  /** Past-date offers copied to DealArchive just before (deal-archive.ts); equals `expired`. */
  archived: number;
  /** Products whose category came from a cached classifier result (`llm`). */
  byClassifier: number;
  /** Of the products decided after writing, those on the review list. */
  conflicts: number;
  /** Cached results made from different evidence (to classify again in step 6). */
  stale: number;
}

export async function persistOffers(
  scraper: Pick<Scraper, "slug" | "name" | "logoUrl">,
  offers: ScrapedOffer[],
): Promise<PersistResult> {
  const now = new Date();

  // 1. Supermarket row. `logoUrl` is curated reference data owned by the seed
  //    (self-hosted /logos/* brand assets), so we only set it when first creating
  //    a store — never on update, or a re-scrape would overwrite the local logo
  //    with the scraper's generic fallback (e.g. a Clearbit URL).
  const market = await db.supermarket.upsert({
    where: { slug: scraper.slug },
    update: { name: scraper.name },
    create: { slug: scraper.slug, name: scraper.name, logoUrl: scraper.logoUrl ?? null },
    // Only the id: reading every column would fail on a database that doesn't
    // have lastScrapedAt yet (see markScraped).
    select: { id: true },
  });

  // 2. Resolve products, creating any we haven't seen before. Pre-load the
  //    existing catalogue once to avoid a query per offer, with the columns the
  //    loop below writes, so an unchanged product isn't written again.
  const existing = await db.product.findMany({
    select: {
      id: true, name: true, brand: true, contentAmount: true, contentUnit: true,
      category: true, categorySource: true, subcategory: true, description: true, imageUrl: true, url: true,
    },
  });
  const storedProduct = new Map<string, Record<string, unknown>>(existing.map((p) => [p.id, p]));
  // Build the match index from the SAME normaliser applied to stored products, so
  // an incoming offer and an existing product that denote the same article land
  // on the same key. contentAmount is a Prisma Decimal → plain number.
  const idByKey = new Map(
    existing.map((p) => [
      productMatchKey({
        name: p.name,
        brand: p.brand,
        contentAmount: p.contentAmount == null ? null : Number(p.contentAmount),
        contentUnit: p.contentUnit,
      }),
      p.id,
    ]),
  );

  // Manual category pins (see CategoryOverride). Loaded once and applied over the
  // scraper's computed category below, so a human correction survives every
  // re-scrape instead of being overwritten when the product reappears.
  const overrides = new Map(
    (await db.categoryOverride.findMany({ select: { productMatchKey: true, category: true } })).map(
      (o) => [o.productMatchKey, o.category] as const,
    ),
  );

  // Products with a cached classifier result: their category is decided after the
  // offers are written (redecide.ts), so the loop below leaves it alone.
  const classified = new Set(
    (await db.productClassification.findMany({ select: { productId: true } })).map((c) => c.productId),
  );

  // This supermarket's still-running offers: the candidates for a deal whose pack
  // size changed (below), and what the offer plan in step 3 updates in place.
  const activeExisting = await db.offer.findMany({
    where: { supermarketId: market.id, validUntil: { gte: now } },
    select: {
      id: true,
      productId: true,
      salePrice: true,
      originalPrice: true,
      validFrom: true,
      // The rest of what step 4 writes, to leave an unchanged offer alone.
      salePriceMax: true,
      originalPriceMax: true,
      discountPercent: true,
      offerText: true,
      pricePerUnit: true,
      pricePerUnitOf: true,
      storeCategory: true,
      imageUrl: true,
      url: true,
      dealKind: true,
      dealMinQuantity: true,
      itemPrice: true,
      validUntil: true,
      product: {
        select: {
          name: true,
          brand: true,
          contentAmount: true,
          contentUnit: true,
          offers: { where: { supermarketId: { not: market.id }, validUntil: { gte: now } }, select: { id: true }, take: 1 },
        },
      },
    },
  });

  // A deal whose pack size changed since the last scrape gets a new match key.
  // It keeps the product its running offer is on (size-change.ts), so the deal
  // isn't shown twice and keeps its English name, category and favourites.
  const keys = offers.map((o) =>
    productMatchKey({ name: o.name, brand: o.brand, contentAmount: o.contentAmount, contentUnit: o.contentUnit }),
  );
  const hitByKey = new Set(keys.map((k) => idByKey.get(k)).filter(Boolean));
  const takeable = activeExisting.filter((o) => !hitByKey.has(o.productId) && o.product.offers.length === 0);
  const resize = matchSizeChanges(
    offers.map((o, i) =>
      idByKey.has(keys[i]) ? null : { name: o.name, brand: o.brand, salePrice: o.salePrice == null ? null : round2(o.salePrice), validFrom: o.validFrom },
    ),
    takeable.map((o) => ({
      productId: o.productId,
      name: o.product.name,
      brand: o.product.brand,
      salePrice: o.salePrice == null ? null : Number(o.salePrice),
      validFrom: o.validFrom,
    })),
  );
  // The match key each taken-over product had, for a manual pin made under it.
  const oldKeyOf = new Map(
    takeable.map((o) => [
      o.productId,
      productMatchKey({
        name: o.product.name,
        brand: o.product.brand,
        contentAmount: o.product.contentAmount == null ? null : Number(o.product.contentAmount),
        contentUnit: o.product.contentUnit,
      }),
    ]),
  );

  // Photo links (image-check.ts): each offer takes the first of its links that
  // isn't dead (the store's photo, then any fallbacks the scraper sent). The
  // stored photos of the products these offers land on are checked too, so one
  // that died is cleared when the scrape has nothing better.
  const storedImageOf = (id: string | undefined) => {
    const url = id ? storedProduct.get(id)?.imageUrl : null;
    return typeof url === "string" ? url : null;
  };
  const ownImage = offers.map((o) => safeHttpUrl(o.imageUrl));
  const images = await resolveImages(
    offers.map((o, i) =>
      [ownImage[i], ...(o.imageFallbacks ?? []).map(safeHttpUrl)].filter((u): u is string => !!u),
    ),
    keys.map((k) => storedImageOf(idByKey.get(k))).filter((u): u is string => !!u),
  );
  if (!images.trusted) {
    console.warn(`persist: most ${scraper.slug} photo links looked dead; kept them all unchecked`);
  }
  const deadImages = ownImage.filter((u) => u && images.states.get(u) === "dead").length;
  const imageFallbacks = images.picked.filter((u, i) => u && u !== ownImage[i]).length;

  let created = 0;
  let resized = 0;
  const resolved: { offer: ScrapedOffer; productId: string; imageUrl: string | null }[] = [];
  for (const [i, offer] of offers.entries()) {
    const imageUrl = images.picked[i];
    const key = keys[i];
    const resizedId = idByKey.get(key) ? undefined : resize.get(i);
    // A pin made under the product's old key moves to its new key.
    const oldPin = resizedId ? overrides.get(oldKeyOf.get(resizedId)!) : undefined;
    if (oldPin && !overrides.has(key)) {
      await db.categoryOverride.upsert({
        where: { productMatchKey: key },
        update: {},
        create: { productMatchKey: key, category: oldPin },
      });
      overrides.set(key, oldPin);
    }
    // Precedence: a manual pin wins over the scraper's computed category; else use
    // what the scraper produced, recording how it was decided (`source` when the
    // scraper set it, otherwise the keyword `rule` default).
    const pinned = overrides.get(key);
    const category = pinned ?? offer.category;
    const categorySource = pinned
      ? CategorySource.manual
      : (offer.categorySource ?? CategorySource.rule);

    let productId = idByKey.get(key) ?? resizedId;
    if (resizedId) {
      idByKey.set(key, resizedId);
      resized++;
    }
    if (!productId) {
      const product = await db.product.create({
        data: {
          name: offer.name,
          brand: offer.brand,
          category,
          categorySource,
          subcategory: offer.subcategory,
          description: offer.description,
          imageUrl,
          url: safeHttpUrl(offer.deepLink),
          contentAmount: offer.contentAmount ?? null,
          contentUnit: offer.contentUnit ?? null,
        },
      });
      productId = product.id;
      idByKey.set(key, productId);
      storedProduct.set(productId, product);
      created++;
    } else {
      // Keep category/image fresh — the source is the source of truth (except a
      // manual pin, applied above). A classified product's category is set after
      // the offers are written, from all its stores' labels and the cached result.
      const decideLater = !pinned && classified.has(productId);
      const data = {
        ...(decideLater ? {} : { category, categorySource }),
        subcategory: offer.subcategory,
        // Validate when a value is supplied; leave the stored value untouched
        // when the source omitted it (undefined = "no change" in Prisma). The
        // description works the same way: a product sold at several stores keeps
        // the last description any of them sent.
        description: offer.description ?? undefined,
        // A working photo replaces the stored one; with none, a stored photo the
        // check found dead is cleared, and any other is kept.
        imageUrl: imageUrl ?? (images.states.get(storedImageOf(productId) ?? "") === "dead" ? null : undefined),
        url: offer.deepLink ? safeHttpUrl(offer.deepLink) : undefined,
        // A taken-over product gets the size exactly as now sent, none
        // included: it is on offer at this store only, and its key must match
        // the next scrape's.
        contentAmount: resizedId ? (offer.contentAmount ?? null) : (offer.contentAmount ?? undefined),
        contentUnit: resizedId ? (offer.contentUnit ?? null) : (offer.contentUnit ?? undefined),
      };
      // Only what differs from the stored row. A product sent twice in one run
      // compares against what the first write left.
      const stored = storedProduct.get(productId);
      const changes = stored ? changedFields(stored, data) : data;
      if (changes) {
        await db.product.update({ where: { id: productId }, data: changes });
        if (stored) Object.assign(stored, changes);
      }
    }
    resolved.push({ offer, productId, imageUrl });
  }

  // 3. Work out which scraped offers update this supermarket's still-running
  //    offers in place vs. are new (offer-plan.ts). Nothing here removes an
  //    active offer — that only happens in the delete below, and only once an
  //    offer is past its validUntil.

  const writes: OfferWrite[] = resolved.map(({ offer, productId, imageUrl }) => {
    const salePrice = offer.salePrice != null ? round2(offer.salePrice) : null;
    const salePriceMax = offer.salePriceMax != null ? round2(offer.salePriceMax) : null;
    const parsed = parseDeal(offer.offerText, salePrice, salePriceMeans(scraper.slug));
    // A group of products at different prices (AH "1 euro korting" on six kinds
    // of chicken, 2,59–5,25) has no one item price: the lowest would read as
    // what any of them costs in the basket, price history and "eerder goedkoper".
    const deal = salePriceMax != null ? { ...parsed, itemPrice: null } : parsed;
    // Per item when buying the deal's quantity, so "2 voor 5,00" compares at
    // 2,50 an item (it was 5,00 an item: the bundle price over one item's size).
    // None when the price covers several pack sizes ("Pak 16 of 36 stuks"): the
    // card shows a range for those (src/lib/pack-sizes.ts), and one guessed
    // figure must not win the unit-price sort or "Beste deal".
    const onePackSize = packSizes(offer.description, offer.contentAmount, offer.contentUnit).kind === "one";
    const pricePerUnit =
      onePackSize && deal.itemPrice != null && offer.contentAmount && offer.contentAmount > 0
        ? round4(deal.itemPrice / offer.contentAmount)
        : null;
    return {
      productId,
      // The deal's identity within this store, so a deal that moved to another
      // product keeps its row (offer-plan.ts) instead of leaving it behind.
      deal: dealKey({ name: offer.name, brand: offer.brand, salePrice, validFrom: offer.validFrom }),
      data: {
        salePrice,
        originalPrice: offer.originalPrice != null ? round2(offer.originalPrice) : null,
        salePriceMax,
        originalPriceMax: offer.originalPriceMax != null ? round2(offer.originalPriceMax) : null,
        discountPercent: offer.discountPercent != null ? Math.round(offer.discountPercent) : null,
        offerText: offer.offerText ?? null,
        pricePerUnit,
        pricePerUnitOf: pricePerUnit != null ? offer.contentUnit : null,
        storeCategory: offer.storeCategory,
        url: safeHttpUrl(offer.deepLink),
        imageUrl,
        dealKind: deal.kind,
        dealMinQuantity: deal.minQuantity,
        itemPrice: deal.itemPrice != null ? roundCents(deal.itemPrice) : null,
        validFrom: offer.validFrom,
        validUntil: offer.validUntil,
      },
    };
  });

  const plan = buildOfferPlan(
    activeExisting.map((o) => ({
      id: o.id,
      productId: o.productId,
      salePrice: o.salePrice == null ? null : Number(o.salePrice),
      originalPrice: o.originalPrice == null ? null : Number(o.originalPrice),
      validFrom: o.validFrom,
      deal: dealKey({
        name: o.product.name,
        brand: o.product.brand,
        salePrice: o.salePrice == null ? null : Number(o.salePrice),
        validFrom: o.validFrom,
      }),
    })),
    writes,
    now,
  );

  // 4. Apply everything in one transaction so readers never see a half-updated
  //    ad: archive and prune past-date offers, refresh the ones still running,
  //    insert the new ones, and append any price-history points (sale and
  //    regular prices, in one insert).
  // The past-date offers are read first and then deleted by id, so exactly the
  // rows that were archived are removed (deal-archive.ts). One that expires
  // between the read and the delete can't: `now` is fixed for the whole run, and
  // the running offers updated below are all on or after it.
  const expiredOffers = await db.offer.findMany({
    where: { supermarketId: market.id, validUntil: { lt: now } },
    select: ARCHIVED_OFFER_FIELDS,
  });
  // Sale points carry their deal (history-note.ts reads it); regular points don't.
  const point = (isOffer: boolean) => (h: { productId: string; price: number } & Partial<HistoryPoint>) => ({
    productId: h.productId,
    supermarketId: market.id,
    price: h.price,
    isOffer,
    dealKind: h.dealKind ?? null,
    dealMinQuantity: h.dealMinQuantity ?? null,
    itemPrice: h.itemPrice ?? null,
    recordedAt: now,
  });
  // A running offer the scrape sent with the values it already has is not
  // written again (it would only cost a query).
  const storedOffer = new Map<string, Record<string, unknown>>(activeExisting.map((o) => [o.id, o]));
  const updates = plan.updates.filter((u) => {
    const stored = storedOffer.get(u.id);
    return !stored || changedFields(stored, { ...u.data, productId: u.productId }) !== null;
  });
  const [archived, expired] = await db.$transaction([
    db.dealArchive.createMany({ data: archiveRows(expiredOffers), skipDuplicates: true }),
    db.offer.deleteMany({
      where: { id: { in: expiredOffers.map((o) => o.id) }, validUntil: { lt: now } },
    }),
    // A row whose deal moved to another product moves with it (offer-plan.ts).
    ...updates.map((u) =>
      db.offer.update({ where: { id: u.id }, data: u.productId ? { ...u.data, productId: u.productId } : u.data }),
    ),
    ...plan.creates.map((c) =>
      db.offer.create({ data: { productId: c.productId, supermarketId: market.id, ...c.data } }),
    ),
    db.priceHistory.createMany({
      data: [...plan.history.map(point(true)), ...plan.regular.map(point(false))],
    }),
  ]);

  await markScraped(market.id, now);
  const decided = await decideWritten([...new Set(resolved.map((r) => r.productId))]);

  return {
    supermarket: scraper.slug,
    products: created,
    resized,
    offers: updates.length + plan.creates.length,
    created: plan.creates.length,
    updated: updates.length,
    unchanged: plan.updates.length - updates.length,
    moved: plan.updates.filter((u) => u.productId).length,
    expired: expired.count,
    archived: archived.count,
    deadImages,
    imageFallbacks,
    ...decided,
  };
}

/**
 * The full decision (redecide.ts) for the products this run wrote, now that their
 * offers carry this store's label: a manual pin, a single-category label across
 * all their stores, or the cached classifier result. Products with none of these
 * keep the scraper's own decision. A failure here only logs: the offers are saved,
 * and the next run or db:recategorize decides again.
 */
async function decideWritten(productIds: string[]): Promise<{ byClassifier: number; conflicts: number; stale: number }> {
  try {
    const rows = (await redecide({ id: { in: productIds } })).filter((r) => r.toSource !== CategorySource.rule);
    await writeDecisions(rows);
    return {
      byClassifier: rows.filter((r) => r.toSource === CategorySource.llm).length,
      conflicts: rows.filter((r) => r.conflict).length,
      stale: rows.filter((r) => r.stale).length,
    };
  } catch (err) {
    console.warn("persist: could not apply the classifier decisions; categories stay as scraped", err);
    return { byClassifier: 0, conflicts: 0, stale: 0 };
  }
}

/**
 * Records when this store was last fetched (shown on the site as "Laatst
 * bijgewerkt"). Runs after the offers are written. A database without the
 * lastScrapedAt column yet (migration 20261209150000 not applied) only logs a
 * warning: the scrape itself has succeeded.
 */
async function markScraped(id: string, at: Date): Promise<void> {
  try {
    await db.supermarket.update({ where: { id }, data: { lastScrapedAt: at }, select: { id: true } });
  } catch (err) {
    console.warn("persist: could not set Supermarket.lastScrapedAt (migration applied?)", err);
  }
}
