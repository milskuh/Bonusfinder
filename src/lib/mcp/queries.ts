// src/lib/mcp/queries.ts
// Database access for the three MCP tools. Built on the same pieces as the site:
// the feed's timeframe predicate, the site's search (src/lib/queries/search.ts:
// whole words of the search terms, name and brand, plus the typing rule) and the
// pure basket optimiser (optimizeBasket).
//
// Cost is bounded per call, whatever the input:
//   - every tool runs a fixed, small number of parameterised queries (the
//     shopping list is matched for all items in one query, not one per item);
//   - each search query runs with a 3-second statement_timeout, so no input,
//     however broad, can hold the database connection longer than that;
//   - the broad mode (completing an unfinished last word) needs at least 3
//     characters, as the site's typing rule does;
//   - results go in the MCP's own small cache (not the site's), so a burst of
//     unique assistant queries can't evict the pages' cache entries.
// Only offer, product and store columns are ever selected — no user data is
// reachable from here. Scraped strings are cleaned (cleanText) before they
// reach the assistant.
import { Prisma, type Category } from "@prisma/client";
import { db } from "@/lib/db";
import { createCache } from "@/lib/cache";
import { completeLastWords, findProducts, onOfferScope } from "@/lib/queries/search";
import { matchSql, queryWords, wordsTsQuery } from "@/lib/search/query";
import { optimizeBasket, type BasketLine, type BasketOffer } from "@/lib/queries/basket";
import { endDayNL } from "@/lib/seo";
import type { Timeframe } from "@/lib/validation/filters";
import {
  PROMO_PATTERNS,
  categoryKey,
  cleanText,
  contentLabel,
  discountFromText,
  euros,
  feedLink,
  isoDateNL,
  listingLink,
  offerLink,
  priceNote,
  timeframeForWeek,
  type PromoType,
  type SupermarketSlug,
  type Week,
} from "./format";

// Offers only change on an ingest run (three times a day), so two minutes of
// in-process caching is safe and keeps repeated assistant calls off the DB.
const TTL_MS = 120_000;
// Rows considered per product comparison — far above any real result.
const COMPARE_LIMIT = 200;
/** Per-query ceiling; a normal tool query takes a few to a few hundred ms. */
export const STATEMENT_TIMEOUT_MS = 3000;
/** Shortest term the broad mode (completing the last word) runs for. */
export const MIN_BROAD_CHARS = 3;

const cached = createCache(100);

/**
 * Run one query inside a transaction with a local statement timeout. SET LOCAL
 * lasts only for this transaction, so the setting never leaks to other queries
 * on the pooled connection. Postgres cancels a query that runs over, and the
 * tool returns its generic error.
 */
async function bounded<T>(query: Prisma.PrismaPromise<T>): Promise<T> {
  const [, result] = await db.$transaction([
    db.$executeRawUnsafe(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`),
    query,
  ]);
  return result;
}

/** Whether a term is long enough for the broad mode. */
export const broadAllowed = (term: string) => term.trim().length >= MIN_BROAD_CHARS;

// ---------------------------------------------------------------------------
// SQL building blocks (all user input goes in as bound parameters)
// ---------------------------------------------------------------------------

/**
 * "exact": every word must be a whole word of the product (its search terms, name
 *          or brand) — "melk" matches "Halfvolle melk", not "Melkchocolade".
 * "breed": the site's own search — as "exact", but when nothing on offer matches,
 *          an unfinished last word completes ("choc" → chocolade).
 */
type MatchMode = "exact" | "breed";

/**
 * The words a query matches on, as the site resolves them (getOffers), so a
 * "breed" match and the checkdebonus.nl link built from the same term agree.
 * `completed`: the last word was completed.
 */
async function resolveWords(q: string, mode: MatchMode, now: Date): Promise<{ words: string[]; completed: boolean }> {
  if (mode === "exact") return { words: queryWords(q), completed: false };
  const search = await findProducts(q, { scope: onOfferScope(now), limit: 1 });
  return { words: search.words, completed: search.mode === "prefix" };
}

/** Mirrors timeframeWhere() (src/lib/queries/timeframe.ts) for raw SQL. */
function timeframeSql(timeframe: Timeframe, now: Date): Prisma.Sql {
  return timeframe === "upcoming"
    ? Prisma.sql`o."validFrom" > ${now}`
    : Prisma.sql`o."validFrom" <= ${now} AND o."validUntil" >= ${now}`;
}

interface OfferFilter {
  timeframe: Timeframe;
  now: Date;
  /** Search words, resolved (resolveWords); empty matches nothing. */
  words?: string[];
  promo?: PromoType;
  supermarket?: SupermarketSlug;
  category?: Category;
  onlyPriced?: boolean;
}

function whereSql(f: OfferFilter): Prisma.Sql {
  const conds: Prisma.Sql[] = [timeframeSql(f.timeframe, f.now)];
  if (f.words) conds.push(f.words.length ? matchSql(f.words) : Prisma.sql`FALSE`);
  if (f.promo) {
    // offerText is the store's raw label ("1 + 1 GRATIS"); squash case and
    // whitespace, then match the fixed server-side pattern for this promo type.
    conds.push(
      Prisma.sql`regexp_replace(lower(o."offerText"), ${"\\s+"}, '', 'g') ~ ${PROMO_PATTERNS[f.promo]}`,
    );
  }
  if (f.supermarket) conds.push(Prisma.sql`s."slug" = ${f.supermarket}`);
  if (f.category) conds.push(Prisma.sql`p."category"::text = ${f.category}`);
  if (f.onlyPriced) conds.push(Prisma.sql`o."salePrice" IS NOT NULL`);
  return Prisma.join(conds, " AND ");
}

const FROM_SQL = Prisma.sql`
  FROM "Offer" o
  JOIN "Product" p ON p.id = o."productId"
  JOIN "Supermarket" s ON s.id = o."supermarketId"`;

// ---------------------------------------------------------------------------
// Offer shape
// ---------------------------------------------------------------------------

const offerSelect = {
  id: true,
  salePrice: true,
  originalPrice: true,
  salePriceMax: true,
  originalPriceMax: true,
  discountPercent: true,
  offerText: true,
  pricePerUnit: true,
  pricePerUnitOf: true,
  validFrom: true,
  validUntil: true,
  supermarket: { select: { slug: true, name: true } },
  product: {
    select: {
      name: true,
      brand: true,
      category: true,
      contentAmount: true,
      contentUnit: true,
    },
  },
} satisfies Prisma.OfferSelect;

type OfferRow = Prisma.OfferGetPayload<{ select: typeof offerSelect }>;

/** Load offers by id, keeping the order of `ids` (the SQL ranking). */
async function loadOffers(ids: string[]): Promise<OfferRow[]> {
  if (ids.length === 0) return [];
  const rows = await db.offer.findMany({ where: { id: { in: ids } }, select: offerSelect });
  const pos = new Map(ids.map((id, i) => [id, i]));
  return rows.map(cleanRow).sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
}

/** Clean every scraped string on a row once, so nothing downstream sees raw text. */
function cleanRow(o: OfferRow): OfferRow {
  return {
    ...o,
    offerText: cleanText(o.offerText),
    supermarket: { ...o.supermarket, name: cleanText(o.supermarket.name) ?? o.supermarket.slug },
    product: {
      ...o.product,
      name: cleanText(o.product.name) ?? "",
      brand: cleanText(o.product.brand),
    },
  };
}

/** Drop null/undefined fields so the model isn't fed a wall of `null`s. */
function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v != null)) as Partial<T>;
}

function linkFor(o: OfferRow, now: Date): string {
  return offerLink(
    { productName: o.product.name, supermarketSlug: o.supermarket.slug, validFrom: o.validFrom },
    now,
  );
}

function priceFields(o: OfferRow) {
  const salePrice = euros(o.salePrice);
  const originalPrice = euros(o.originalPrice);
  // A deal on several products at different prices: the highest of each.
  const salePriceMax = euros(o.salePriceMax);
  const originalPriceMax = euros(o.originalPriceMax);
  const discountPercent = o.discountPercent ?? discountFromText(o.offerText);
  return {
    prijs: salePrice,
    prijs_max: salePriceMax,
    normale_prijs: originalPrice,
    normale_prijs_max: originalPriceMax,
    korting_procent: discountPercent,
    actie: o.offerText,
    prijs_toelichting: priceNote({
      salePrice,
      originalPrice,
      salePriceMax,
      originalPriceMax,
      discountPercent,
      offerText: o.offerText,
    }),
  };
}

function formatOffer(o: OfferRow, now: Date) {
  return compact({
    product: o.product.name,
    merk: o.product.brand,
    supermarkt: o.supermarket.name,
    supermarkt_id: o.supermarket.slug,
    ...priceFields(o),
    prijs_per_eenheid: euros(o.pricePerUnit),
    per: o.pricePerUnitOf,
    inhoud: contentLabel(o.product.contentAmount, o.product.contentUnit),
    categorie: categoryKey(o.product.category),
    geldig_van: isoDateNL(o.validFrom),
    geldig_tot: endDayNL(o.validUntil),
    link: linkFor(o, now),
  });
}

const allSupermarkets = () =>
  cached("mcp:supermarkets", 10 * 60_000, () =>
    db.supermarket.findMany({ select: { slug: true, name: true }, orderBy: { name: "asc" } }),
  );

// ---------------------------------------------------------------------------
// 1. zoek_aanbiedingen
// ---------------------------------------------------------------------------

export type SearchSort = "korting" | "prijs" | "prijs_per_eenheid";

export interface SearchOffersInput {
  query?: string;
  supermarket?: SupermarketSlug;
  category?: Category;
  promo?: PromoType;
  onlyPriced: boolean;
  sort: SearchSort;
  week: Week;
  limit: number;
}

const SEARCH_ORDER: Record<SearchSort, Prisma.Sql> = {
  korting: Prisma.sql`o."discountPercent" DESC NULLS LAST, o."salePrice" ASC NULLS LAST, o.id`,
  prijs: Prisma.sql`o."salePrice" ASC NULLS LAST, o.id`,
  prijs_per_eenheid: Prisma.sql`o."pricePerUnit" ASC NULLS LAST, o."salePrice" ASC NULLS LAST, o.id`,
};

export function searchOffers(input: SearchOffersInput, now = new Date()) {
  return cached(`mcp:zoek:${JSON.stringify(input)}`, TTL_MS, () => searchOffersFromDb(input, now));
}

async function searchOffersFromDb(input: SearchOffersInput, now: Date) {
  const timeframe = timeframeForWeek(input.week);
  const query = input.query?.trim() || undefined;
  const words = query ? (await resolveWords(query, broadAllowed(query) ? "breed" : "exact", now)).words : undefined;

  // One query: filter, rank, page, and the total via a window count.
  const rows = await bounded(db.$queryRaw<Array<{ id: string; total: number }>>(Prisma.sql`
    SELECT o.id, count(*) OVER()::int AS total
    ${FROM_SQL}
    WHERE ${whereSql({
      timeframe,
      now,
      words,
      promo: input.promo,
      supermarket: input.supermarket,
      category: input.category,
      onlyPriced: input.onlyPriced,
    })}
    ORDER BY ${SEARCH_ORDER[input.sort]}
    LIMIT ${input.limit}
  `));
  const offers = await loadOffers(rows.map((r) => r.id));

  return {
    week: input.week,
    totaal_gevonden: rows[0]?.total ?? 0,
    getoond: offers.length,
    aanbiedingen: offers.map((o) => formatOffer(o, now)),
    alle_resultaten_op_bonusfinder: listingLink({
      q: query,
      supermarket: input.supermarket,
      category: input.category,
      timeframe,
    }),
  };
}

// ---------------------------------------------------------------------------
// 2. vergelijk_product
// ---------------------------------------------------------------------------

export interface CompareProductInput {
  product: string;
  category?: Category;
  week: Week;
}

export function compareProduct(input: CompareProductInput, now = new Date()) {
  return cached(`mcp:vergelijk:${JSON.stringify(input)}`, TTL_MS, () =>
    compareProductFromDb(input, now),
  );
}

async function compareIds(input: CompareProductInput, timeframe: Timeframe, now: Date, words: string[]) {
  const rows = await bounded(db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT o.id
    ${FROM_SQL}
    WHERE ${whereSql({ timeframe, now, words, category: input.category })}
    ORDER BY o."pricePerUnit" ASC NULLS LAST, o."salePrice" ASC NULLS LAST, o.id
    LIMIT ${COMPARE_LIMIT}
  `));
  return rows.map((r) => r.id);
}

async function compareProductFromDb(input: CompareProductInput, now: Date) {
  const timeframe = timeframeForWeek(input.week);
  let match: "exact" | "breed" | "geen" = "exact";
  let ids = await compareIds(input, timeframe, now, queryWords(input.product));
  if (ids.length === 0 && broadAllowed(input.product)) {
    const broad = await resolveWords(input.product, "breed", now);
    if (broad.completed) {
      match = "breed";
      ids = await compareIds(input, timeframe, now, broad.words);
    }
  }
  if (ids.length === 0) match = "geen";
  // Already ordered: lowest unit price first; offers without a unit price (the
  // store didn't publish a pack size) follow, by shelf price.
  const rows = await loadOffers(ids);

  // One entry per store: its best match, plus up to two runner-ups so the
  // assistant can tell "same product" from "similar product".
  const byStore = new Map<string, OfferRow[]>();
  for (const o of rows) {
    const list = byStore.get(o.supermarket.slug);
    if (list) list.push(o);
    else byStore.set(o.supermarket.slug, [o]);
  }

  const perStore = [...byStore.values()].map(([best, ...rest]) => ({
    ...formatOffer(best, now),
    ...(rest.length > 0 && {
      andere_treffers: rest.slice(0, 2).map((o) =>
        compact({
          product: o.product.name,
          ...priceFields(o),
          prijs_per_eenheid: euros(o.pricePerUnit),
          per: o.pricePerUnitOf,
          link: linkFor(o, now),
        }),
      ),
    }),
  }));

  const stores = await allSupermarkets();
  const without = stores.filter((s) => !byStore.has(s.slug)).map((s) => s.name);

  return {
    zoekterm: input.product,
    ...(input.category && { categorie: categoryKey(input.category) }),
    week: input.week,
    // "exact" = whole-word match; "breed" = nothing matched exactly, so the last
    // word was completed ("choc" → chocolade) and may mean a different product.
    match,
    aantal_supermarkten: perStore.length,
    per_supermarkt: perStore,
    niet_in_de_aanbieding_bij: without,
    link: feedLink({ q: input.product, timeframe }),
  };
}

// ---------------------------------------------------------------------------
// 3. goedkoopste_winkel_voor_lijst
// ---------------------------------------------------------------------------

export interface ShoppingListInput {
  items: Array<{ product: string; aantal: number; category?: Category }>;
  week: Week;
}

export function cheapestStoreForList(input: ShoppingListInput, now = new Date()) {
  return priceList(input, now);
}

/**
 * The DB part of a list: which offer each item matches per store. Cached on the
 * terms, categories and week only. Quantities don't change the matches, so a
 * caller varying "aantal" can't bypass the cache and re-run the query.
 */
function matchList(input: ShoppingListInput, now: Date) {
  const key = JSON.stringify({
    w: input.week,
    i: input.items.map((i) => [i.product.trim().toLowerCase(), i.category ?? ""]),
  });
  return cached(`mcp:lijst:${key}`, TTL_MS, () => matchListFromDb(input, now));
}

async function matchListFromDb(input: ShoppingListInput, now: Date) {
  const timeframe = timeframeForWeek(input.week);
  const { items } = input;
  // Whole-word match for every item first; items with no hit get the broad
  // site search. At most two matching queries, one completion query and one
  // load, for any list.
  const all = items.map((_, i) => i);
  const exact = await matchListItems(items, all, "exact", timeframe, now);
  const hit = new Set(exact.map((m) => m.idx));
  const broad = await matchListItems(items, all.filter((i) => !hit.has(i)), "breed", timeframe, now);
  const matches = [...exact, ...broad];
  const offers = await loadOffers(matches.map((m) => m.id));
  return { matches, broadItems: [...new Set(broad.map((m) => m.idx))], offers };
}

const fromCents = (c: number) => Math.round(c) / 100;
const toCents = (d: Prisma.Decimal | null) => (d == null ? null : Math.round(Number(d) * 100));

/**
 * For each list item (by its index), the cheapest matching offer per store — or,
 * where a store has only price-less promos for it, one of those. One query for
 * the whole list: the items are unnested into rows and joined against products,
 * so the cost doesn't grow per item. `cat` is '' when the item has no category.
 */
async function matchListItems(
  items: ShoppingListInput["items"],
  indexes: number[],
  mode: MatchMode,
  timeframe: Timeframe,
  now: Date,
): Promise<Array<{ idx: number; id: string }>> {
  // Each item's words; in broad mode the last one completed, as the site's search
  // does when nothing matches. Items with nothing to match are left out.
  let words = indexes.map((i) => queryWords(items[i].product));
  if (mode === "breed") {
    const completions = await completeLastWords(
      words.map((w, k) => (broadAllowed(items[indexes[k]].product) ? w : [])),
      onOfferScope(now),
    );
    words = words.map((w, k) => (completions[k] ? [...w.slice(0, -1), completions[k]!] : []));
  }
  const keep = indexes.map((_, k) => k).filter((k) => words[k].length > 0);
  indexes = keep.map((k) => indexes[k]);
  if (indexes.length === 0) return [];
  const tsqs = keep.map((k) => wordsTsQuery(words[k]));
  const cats = indexes.map((i) => items[i].category ?? "");

  const rows = await bounded(db.$queryRaw<Array<{ pos: number; id: string }>>(Prisma.sql`
    SELECT DISTINCT ON (t.pos, o."supermarketId") t.pos::int AS pos, o.id
    FROM unnest(${tsqs}::text[], ${cats}::text[]) WITH ORDINALITY AS t(tsq, cat, pos)
    JOIN "Product" p ON p."searchWords" @@ to_tsquery('simple', t.tsq) AND (t.cat = '' OR p."category"::text = t.cat)
    JOIN "Offer" o ON o."productId" = p.id AND ${timeframeSql(timeframe, now)}
    ORDER BY t.pos, o."supermarketId", o."salePrice" ASC NULLS LAST, o.id
  `));
  // `pos` is 1-based within `indexes`; map back to the item's list index.
  return rows.map((r) => ({ idx: indexes[r.pos - 1], id: r.id }));
}

async function priceList(input: ShoppingListInput, now: Date) {
  const timeframe = timeframeForWeek(input.week);
  const { items } = input;

  const matched = await matchList(input, now);
  const matches = matched.matches;
  const broadItems = new Set(matched.broadItems);
  const offersById = new Map(matched.offers.map((o) => [o.id, o]));

  // Each item becomes a pseudo-product (key item-<i>) so the site's basket
  // optimiser prices the list exactly as it prices a stored basket. The SQL
  // already kept one offer per (item, store), so `chosen` names the offer
  // behind every price.
  const key = (i: number) => `item-${i}`;
  const lines: BasketLine[] = items.map((item, i) => ({
    productId: key(i),
    quantity: item.aantal,
    product: { id: key(i), name: item.product, nameEn: null, brand: null, imageUrl: null },
  }));
  const basketOffers: BasketOffer[] = [];
  const chosen = new Map<string, OfferRow>();
  for (const m of matches) {
    const o = offersById.get(m.id);
    if (!o) continue;
    chosen.set(`${key(m.idx)}|${o.supermarket.slug}`, o);
    basketOffers.push({
      productId: key(m.idx),
      supermarket: { slug: o.supermarket.slug, name: o.supermarket.name, logoUrl: null },
      salePriceCents: toCents(o.salePrice),
      offerText: o.offerText,
    });
  }

  const result = optimizeBasket(lines, basketOffers);
  const itemIndex = (productId: string) => Number(productId.slice("item-".length));

  const lineFor = (productId: string, slug: string, quantity: number, unitCents: number, totalCents: number) => {
    const o = chosen.get(`${productId}|${slug}`);
    return compact({
      item: items[itemIndex(productId)].product,
      aantal: quantity,
      product: o?.product.name,
      prijs: fromCents(unitCents),
      regeltotaal: fromCents(totalCents),
      actie: o?.offerText,
      match: broadItems.has(itemIndex(productId)) ? "breed" : undefined,
      link: o ? linkFor(o, now) : undefined,
    });
  };

  // The optimiser orders stores by total alone, which ranks a store that has one
  // item cheap above one that has the whole list. For "where do I shop" the
  // store that covers the most items wins first, then the lower total.
  const perStore = [...result.singleStore.perStore]
    .sort((a, b) => b.coverage.covered - a.coverage.covered || a.totalCents - b.totalCents)
    .map((p) => {
      const have = new Set(p.lines.map((l) => l.productId));
      return {
        supermarkt: p.supermarket.name,
        supermarkt_id: p.supermarket.slug,
        totaal: fromCents(p.totalCents),
        items_gevonden: `${p.coverage.covered} van ${p.coverage.total}`,
        regels: p.lines.map((l) =>
          lineFor(l.productId, p.supermarket.slug, l.quantity, l.unitPriceCents, l.lineTotalCents),
        ),
        ontbreekt: lines.filter((l) => !have.has(l.productId)).map((l) => l.product.name),
        winkelpagina: listingLink({ supermarket: p.supermarket.slug, timeframe }),
      };
    });

  const best = perStore[0];

  return {
    week: input.week,
    aantal_items: result.itemCount,
    items_met_prijs: result.pricedItemCount,
    goedkoopste_supermarkt: best
      ? { supermarkt: best.supermarkt, totaal: best.totaal, items_gevonden: best.items_gevonden }
      : null,
    per_supermarkt: perStore,
    goedkoopste_combinatie: {
      uitleg: "Elk item bij de winkel waar het het goedkoopst in de aanbieding is.",
      totaal: fromCents(result.multiStore.totalCents),
      aantal_winkels: result.multiStore.storeCount,
      regels: result.multiStore.lines.map((l) => ({
        supermarkt: l.supermarket.name,
        ...lineFor(l.productId, l.supermarket.slug, l.quantity, l.unitPriceCents, l.lineTotalCents),
      })),
    },
    niet_te_prijzen: result.needsAttention.map((n) =>
      compact({
        item: n.product.name,
        aantal: n.quantity,
        reden:
          n.reason === "no-offer"
            ? "geen aanbieding gevonden"
            : "alleen een actie zonder vaste prijs (bijv. 1+1 gratis of % korting op een hele reeks)",
        acties: n.promos.length
          ? n.promos.map((p) => compact({ supermarkt: p.supermarket.name, actie: p.offerText }))
          : undefined,
        link: feedLink({ q: n.product.name, timeframe }),
      }),
    ),
    let_op:
      "Totalen tellen alleen items die die week in de aanbieding zijn met een vaste actieprijs; " +
      "normale winkelprijzen staan niet in check de bonus. Kijk daarom ook naar items_gevonden per winkel. " +
      "Items met match 'breed' zijn op een deel van het woord gevonden; controleer of het juiste product gekozen is.",
    link: feedLink({ timeframe }),
  };
}
