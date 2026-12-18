// src/scrapers/sources/dekamarkt.ts
// Scraper for DekaMarkt, driven by the server-rendered weekly offers page — the
// same plain-HTTP + cheerio approach as sources/dirk.ts and sources/hoogvliet.ts.
//
// dekamarkt.nl is a Nuxt (Vue) app, but the entire weekly ad is server-rendered
// as HTML offer cards, so we never touch the Nuxt payload or the GraphQL gateway
// (web-deka-gateway.dekamarkt.nl) the client uses when signed in: we fetch
//   https://www.dekamarkt.nl/aanbiedingen
// once and parse the DOM with cheerio. (DekaMarkt is Detailresult Groep, like
// Dirk, but its markup is its OWN — `article.product__card`, not Dirk's cards —
// so the two scrapers share no parsing.)
//
// robots.txt (verified 2026-08-06): only `/misc/*` is Disallowed for `*`, then
// `Allow: /` — `/aanbiedingen` is crawlable. Plain `fetch` returns HTTP 200
// (~950 KB) with no bot challenge. We stay gentle regardless: one request, a
// realistic desktop user-agent and `Accept-Language: nl-NL`.
//
// Price shape (see dekamarkt.discovery.md): each card shows a `.chip` promo label
// ("actie! 4,99", "1+1 GRATIS", "2 voor 4,99", "25% KORTING", "per kilo 0,99"),
// a `.prices__offer` sale price (split "3." + "99" spans → 3.99) and an optional
// `.regular-strike` was-price. Crucially DekaMarkt shows an effective *per-unit*
// price even for "1+1 GRATIS"/"2+1 GRATIS" (1.85 vs a 3.70 strike = half), so we
// pass {salePrice, originalPrice, offerText: chip} straight to normalize.ts — its
// isMultiBuyOffer() catches "1+1"/"gratis"/"N voor P" and suppresses the synthetic
// discount, exactly as required. A real "25% KORTING" (1.12 vs 1.49) is a genuine
// per-unit cut and keeps its computed %.
import * as cheerio from "cheerio";
import { db } from "../../lib/db";
import { decideCategory } from "../decide";
import { normalizePrice } from "../normalize";
import { parseSourceSize } from "../source-size";
import type { ScrapedOffer, Scraper } from "../types";

const ORIGIN = "https://www.dekamarkt.nl";
const OFFERS_URL = `${ORIGIN}/aanbiedingen`;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

async function httpText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "nl-NL,nl;q=0.9" },
  });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  return res.text();
}

// --- Pure price/label helpers (exported for testing) -----------------------

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * A euro amount from DekaMarkt's split price markup. The sale price renders as
 * `<span>3.</span><small><span>99</span></small>` (→ "3.99") and the strike as a
 * plain "5.99"; both collapse to a single number once whitespace is removed.
 * Tolerates a comma decimal and a missing-cents "3.-" form. Returns null when
 * there is no parseable amount (e.g. an empty `.regular-strike`).
 */
export function parseDekaPrice(text: string | null): number | null {
  if (!text) return null;
  const cleaned = text.replace(/\s+/g, "").replace(",", ".").replace(/[^\d.]/g, "");
  if (!/\d/.test(cleaned)) return null;
  const v = parseFloat(cleaned);
  return Number.isFinite(v) ? round2(v) : null;
}

/**
 * Parse DekaMarkt's `.addition` pack-size subtitle ("Fles 1.5 liter.",
 * "Doos 15 stuks.", "Blik 25 cl.", "Stuk 650 - 675 gram.") to a base unit
 * (kg / l / stuk). A range keeps the LAST number ("650 - 675 gram" → 0.675 kg);
 * anything unparseable → null (best-effort, as in the other sources).
 *
 * The deal chip can name a multipack the subtitle doesn't: "12-pack 8,49" over
 * "Blik 33 cl." is twelve cans for 8,49. Until 12 December 2026 the size was one
 * can, so the price per litre came out twelve times too high (25,73 for cola).
 */
export function parseDekaContent(text: string | null, offerText: string | null = null): {
  contentAmount: number | null;
  contentUnit: string | null;
} {
  if (!text) return { contentAmount: null, contentUnit: null };
  const s = text.toLowerCase().replace(",", ".");
  const unitRe = "(kilogram|kilo|kg|gram|gr|g|liter|litre|ml|cl|l|stuks|stuk)";
  // A "N x M unit" multipack multiplies; a "A - B unit" range keeps B (the last).
  const mult = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*[x×]\\s*(\\d+(?:\\.\\d+)?)\\s*${unitRe}\\b`));
  const range = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*-\\s*(\\d+(?:\\.\\d+)?)\\s*${unitRe}\\b`));
  const single = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${unitRe}\\b`));
  let value: number;
  let unit: string;
  if (mult) {
    value = Number(mult[1]) * Number(mult[2]);
    unit = mult[3];
  } else if (range) {
    value = Number(range[2]);
    unit = range[3];
  } else if (single) {
    value = Number(single[1]);
    unit = single[2];
  } else {
    return { contentAmount: null, contentUnit: null };
  }
  // "12-pack 8,49", "6-pack 7,99". A subtitle that already says "24 x 30 cl" counts itself.
  const packOf = mult ? 1 : Number(offerText?.match(/^\s*(\d+)\s*-?\s*pack\b/i)?.[1] ?? 1);
  if (packOf >= 2) value *= packOf;
  switch (unit) {
    case "kilogram":
    case "kilo":
    case "kg":
      return { contentAmount: value, contentUnit: "kg" };
    case "gram":
    case "gr":
    case "g":
      return { contentAmount: round3(value / 1000), contentUnit: "kg" };
    case "liter":
    case "litre":
    case "l":
      return { contentAmount: value, contentUnit: "l" };
    case "ml":
      return { contentAmount: round3(value / 1000), contentUnit: "l" };
    case "cl":
      return { contentAmount: round3(value / 100), contentUnit: "l" };
    case "stuks":
    case "stuk":
      return { contentAmount: value, contentUnit: "stuk" };
    default:
      return { contentAmount: null, contentUnit: null };
  }
}

/**
 * The pack size of one card: the `.addition` subtitle as before, else the deal
 * chip ("300 gram 3,99" on Blauwe Bessen, whose subtitle is "Per schaal.").
 *
 * The chip is the amount the price is for, not always the pack (one in four
 * chips with a size differs from the subtitle's size, December 2026), so it
 * only fills a gap: never over a subtitle size, and never when the subtitle
 * says the product is sold loose or by estimate ("Los", "Ca.", "varieert").
 * The `.packaging` note ("bijv. 2 pakken à 250 gram") is an example, never used.
 */
export function dekaSize(addition: string | null, chip: string | null): {
  contentAmount: number | null;
  contentUnit: string | null;
} {
  const fromAddition = parseDekaContent(addition, chip);
  if (fromAddition.contentAmount != null) return fromAddition;
  if (/(?:^|[^a-z])(?:los|ca|circa|varieert)(?:[^a-z]|$)/i.test(addition ?? "")) {
    return { contentAmount: null, contentUnit: null };
  }
  const fromChip = parseSourceSize(chip);
  return fromChip ?? { contentAmount: null, contentUnit: null };
}

// --- Validity helpers (exported for testing) -------------------------------

// Dutch months keyed by their first three letters, so both the header's
// abbreviated "aug" and a packaging note's full "augustus" resolve the same.
const DUTCH_MONTHS: Record<string, number> = {
  jan: 0, feb: 1, maa: 2, mrt: 2, apr: 3, mei: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, okt: 9, nov: 10, dec: 11,
};

const dayStart = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const dayEnd = (d: Date) => {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
};
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

/**
 * Parse a Dutch "day month" date ("10 aug", "8 augustus") to a local Date at
 * midnight. The year is inferred; a date more than ~2 months in the past rolls to
 * next year (handles the Dec→Jan boundary), as the ad always shows a
 * current/near-future date.
 */
export function parseDutchDate(text: string | null, today = new Date()): Date | null {
  const m = text?.match(/(\d{1,2})\s+([a-zA-Z]+)/);
  if (!m) return null;
  const month = DUTCH_MONTHS[m[2].toLowerCase().slice(0, 3)];
  if (month == null) return null;
  const day = Number(m[1]);
  let d = new Date(today.getFullYear(), month, day);
  if (d.getTime() < today.getTime() - 60 * 864e5) {
    d = new Date(today.getFullYear() + 1, month, day);
  }
  return d;
}

/**
 * DekaMarkt's weekly window from its end date: `validUntil` = end of that day,
 * `validFrom` = six days earlier (the ad runs a 7-day Tue→Mon cycle, so `end − 6`
 * is the start). The header's active button reads e.g. "t/m ma 10 aug".
 */
export function periodFromEndDate(endDate: Date): { validFrom: Date; validUntil: Date } {
  return { validFrom: dayStart(addDays(endDate, -6)), validUntil: dayEnd(endDate) };
}

/**
 * The current period's window, also for periods that are not the usual week.
 *
 * The page names only the end date. Around Christmas 2026 DekaMarkt ran one
 * 12-day period, Tue 15 Dec to Sat 26 Dec ("t/m za 26 dec"); end − 6 put its
 * start on 20 Dec, in the future, so no offer counted as running and the
 * nightly run failed on DekaMarkt.
 *
 * - When end − 6 is after `today` the period is longer than a week. It started
 *   on the last Tuesday on or before today: DekaMarkt periods begin on a Tuesday.
 * - `knownStart` is the earliest start already stored for offers ending on the
 *   same day. The earlier of it and the guess wins, so the start found on the
 *   period's first night stays put. persist.ts keys offers on the ISO week of
 *   validFrom, so a start that moved into a later week would duplicate offers.
 */
export function currentPeriod(
  endDate: Date,
  today: Date,
  knownStart: Date | null = null,
): { validFrom: Date; validUntil: Date } {
  const week = periodFromEndDate(endDate);
  let validFrom = week.validFrom;
  if (validFrom.getTime() > today.getTime()) {
    const sinceTuesday = (today.getDay() - 2 + 7) % 7;
    validFrom = dayStart(addDays(today, -sinceTuesday));
  }
  if (knownStart && knownStart.getTime() < validFrom.getTime()) validFrom = dayStart(knownStart);
  return { validFrom, validUntil: week.validUntil };
}

/**
 * A per-card single-day override from the `.packaging` note, e.g.
 * "…Deze aanbieding is alleen geldig op zaterdag 8 augustus" → that day only.
 * Returns null when the note carries no such date (a plain "max. 2 per klant" or
 * an empty note), so the caller keeps the weekly window.
 */
export function parseSingleDayValidity(
  packaging: string | null,
  today: Date,
): { validFrom: Date; validUntil: Date } | null {
  if (!packaging) return null;
  const m = packaging.match(/alleen geldig op\s+\w+\s+(\d{1,2}\s+[a-zA-Z]+)/i);
  if (!m) return null;
  const day = parseDutchDate(m[1], today);
  return day ? { validFrom: dayStart(day), validUntil: dayEnd(day) } : null;
}

// --- Page parsing (exported for testing) -----------------------------------

/** Drop DekaMarkt's ?width= image resize hint for a canonical URL. */
function cleanImage(src: string | undefined): string | null {
  if (!src) return null;
  try {
    const u = new URL(src, ORIGIN);
    u.search = "";
    return u.toString();
  } catch {
    return null;
  }
}

/** The active week button's end date ("t/m ma 10 aug" → 10 Aug), or null. */
export function parseActiveEndDate(html: string, today = new Date()): Date | null {
  const $ = cheerio.load(html);
  const headerEnd = $("button.active").filter((_, b) => /t\/m/i.test($(b).text())).first().text();
  return parseDutchDate(headerEnd, today);
}

/**
 * Parse the DekaMarkt offers page (all department sections) into ScrapedOffers.
 * The weekly window comes from the header's active week button; a card whose
 * `.packaging` note pins it to a single day overrides that. Cards are deduped by
 * `data-product-id`.
 */
export function parseOffersPage(html: string, today = new Date(), knownStart: Date | null = null): ScrapedOffer[] {
  const $ = cheerio.load(html);

  const endDate = parseActiveEndDate(html, today);
  const period = endDate
    ? currentPeriod(endDate, today, knownStart)
    : { validFrom: dayStart(addDays(today, -6)), validUntil: dayEnd(addDays(today, 6)) };

  const byId = new Map<string, ScrapedOffer>();

  $("section.offers__department").each((_, sec) => {
    const section = $(sec);
    const heading = section.find("h3").first().text().replace(/\s+/g, " ").trim();

    section.find("article.product__card[data-product-id]").each((__, node) => {
      const card = $(node);
      const id = card.attr("data-product-id") || "";

      const name = card.find("p.title").first().text().replace(/\s+/g, " ").trim();
      if (!name) return;

      const salePrice = parseDekaPrice(card.find(".prices__offer").first().text());
      if (salePrice == null || salePrice <= 0) return;

      const originalPrice = parseDekaPrice(card.find(".regular-strike").first().text() || null);
      const chip = card.find(".chip").first().text().replace(/\s+/g, " ").trim() || null;
      const addition = card.find(".addition").first().text().replace(/\s+/g, " ").trim() || null;
      const packaging = card.find(".packaging").first().text().replace(/\s+/g, " ").trim() || null;

      const norm = normalizePrice({ salePrice, originalPrice, offerText: chip });
      const { contentAmount, contentUnit } = dekaSize(addition, chip);
      const singleDay = parseSingleDayValidity(packaging, today);
      const validity = singleDay ?? period;

      // The heading goes through the taxonomy map, never in as keyword text:
      // "Vlees(waren), Vis & Vega" holds several category words.
      const decided = decideCategory({ store: "dekamarkt", name, hints: [addition], storeCategory: heading });

      const offer: ScrapedOffer = {
        name,
        brand: null,
        category: decided.category,
        categorySource: decided.categorySource,
        subcategory: heading || null,
        storeCategory: heading || null,
        description: addition,
        imageUrl: cleanImage(card.find("img.image").first().attr("src")),
        deepLink: null, // DekaMarkt offer cards carry no per-product public URL.
        salePrice: norm.salePrice,
        originalPrice: norm.originalPrice,
        discountPercent: norm.discountPercent,
        offerText: norm.offerText,
        contentAmount,
        contentUnit,
        validFrom: validity.validFrom,
        validUntil: validity.validUntil,
      };

      // A handful of items are mirrored in "Extra weekend voordeel" and their real
      // department; keep the first seen (same price/label on both).
      const key = id || name;
      if (!byId.has(key)) byId.set(key, offer);
    });
  });

  return [...byId.values()];
}

// --- Orchestration ----------------------------------------------------------

/** The earliest start stored for DekaMarkt offers that end on `endDate`. */
async function storedPeriodStart(endDate: Date | null): Promise<Date | null> {
  if (!endDate) return null;
  const row = await db.offer.findFirst({
    where: {
      supermarket: { slug: "dekamarkt" },
      validUntil: { gte: dayStart(endDate), lte: dayEnd(endDate) },
    },
    orderBy: { validFrom: "asc" },
    select: { validFrom: true },
  });
  return row?.validFrom ?? null;
}

async function scrape(): Promise<ScrapedOffer[]> {
  const today = new Date();
  const html = await httpText(OFFERS_URL);
  const knownStart = await storedPeriodStart(parseActiveEndDate(html, today));
  const offers = parseOffersPage(html, today, knownStart);
  if (process.env.SCRAPE_DEBUG) console.error(`  [dekamarkt] ${offers.length} offers`);
  if (offers.length === 0) {
    throw new Error("No DekaMarkt offers found (page structure may have changed).");
  }
  return offers;
}

export const dekamarkt: Scraper = {
  slug: "dekamarkt",
  name: "DekaMarkt",
  logoUrl: "/logos/deka.png",
  scrape,
};
