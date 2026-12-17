// Unit tests for the MCP server's pure helpers. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Category } from "@prisma/client";
import {
  PROMO_PATTERNS,
  SUPERMARKET_SLUGS,
  categoryFromInput,
  categoryKey,
  cleanText,
  MAX_TEXT,
  clampQuery,
  discountFromText,
  feedLink,
  listingLink,
  priceNote,
  normalizeSupermarket,
  offerLink,
  squashOfferText,
} from "./format";
import { endDayNL } from "@/lib/seo";

test("store names people type map to slugs", () => {
  assert.equal(normalizeSupermarket("Albert Heijn"), "ah");
  assert.equal(normalizeSupermarket("AH"), "ah");
  assert.equal(normalizeSupermarket("Gall & Gall"), "gall");
  assert.equal(normalizeSupermarket("Deka"), "dekamarkt");
  assert.equal(normalizeSupermarket("Dirk van den Broek"), "dirk");
  assert.equal(normalizeSupermarket("PLUS"), "plus");
  // Unknown input passes through for the enum to reject.
  assert.equal(normalizeSupermarket("Vomar"), "Vomar");
  for (const slug of SUPERMARKET_SLUGS) assert.equal(normalizeSupermarket(slug), slug);
});

test("every category round-trips through its tool key", () => {
  for (const c of Object.values(Category)) {
    assert.equal(categoryFromInput(categoryKey(c)), c);
  }
  assert.equal(categoryFromInput("frisdrank"), Category.SODA);
  assert.equal(categoryFromInput("SODA"), undefined);
});

test("promo patterns match the label spellings found in the data", () => {
  const matches = (type: keyof typeof PROMO_PATTERNS, label: string) =>
    new RegExp(PROMO_PATTERNS[type]).test(squashOfferText(label));

  for (const l of ["1+1 GRATIS", "1 + 1 Gratis", "1+1 gratis"]) assert.ok(matches("1+1 gratis", l), l);
  assert.ok(!matches("1+1 gratis", "2+1 GRATIS"));
  assert.ok(matches("2+1 gratis", "2 + 1 gratis"));
  assert.ok(matches("2e halve prijs", "2E HALVE PRIJS"));
  assert.ok(matches("2e halve prijs", "tweede halve prijs"));
  for (const l of ["2 VOOR 3.99", "2 voor 4,99", "3 VOOR 6.00"]) assert.ok(matches("x voor y", l), l);
  assert.ok(!matches("x voor y", "voor 2,49"));
  assert.ok(matches("% korting", "25% KORTING"));
  assert.ok(!matches("% korting", "Op=Op"));
});

test("feed links use the clean store/category path plus the site's params", () => {
  const url = new URL(feedLink({ q: "kipfilet", supermarket: "ah", category: Category.VLEES, timeframe: "upcoming" }));
  assert.equal(url.origin, "https://checkdebonus.nl");
  assert.equal(url.searchParams.get("q"), "kipfilet");
  assert.equal(url.pathname, "/albert-heijn/vlees");
  assert.equal(url.searchParams.get("supermarkets"), null);
  assert.equal(url.searchParams.get("timeframe"), "upcoming");
  // "current" is the site's default and stays out of the URL.
  assert.equal(new URL(feedLink({ timeframe: "current" })).searchParams.get("timeframe"), null);
});

test("offer links point at next week only for offers that haven't started", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const base = { productName: "Hollandse sperziebonen", supermarketSlug: "dekamarkt" };
  const current = new URL(offerLink({ ...base, validFrom: new Date("2026-12-06T23:00:00Z") }, now));
  const next = new URL(offerLink({ ...base, validFrom: new Date("2026-12-13T23:00:00Z") }, now));
  assert.equal(current.searchParams.get("timeframe"), null);
  assert.equal(next.searchParams.get("timeframe"), "upcoming");
  assert.equal(current.searchParams.get("q"), "Hollandse sperziebonen");
  assert.equal(current.pathname, "/dekamarkt");
});

test("every offer gets a price note, and only published numbers appear in it", () => {
  assert.equal(
    priceNote({ salePrice: 0.97, originalPrice: 1.29, discountPercent: 25, offerText: "25% korting" }),
    "€0,97 in plaats van €1,29 (25% korting)",
  );
  assert.equal(
    priceNote({ salePrice: 2.29, originalPrice: null, discountPercent: null, offerText: "1+1 GRATIS" }),
    "€2,29, actie: 1+1 GRATIS",
  );
  assert.equal(priceNote({ salePrice: 3.29, originalPrice: null, discountPercent: null, offerText: null }), "€3,29");
  assert.match(
    priceNote({ salePrice: null, originalPrice: null, discountPercent: null, offerText: "1+1 gratis" }),
    /^Actie: 1\+1 gratis\. .*geen vaste actieprijs/,
  );
  assert.equal(discountFromText("25% KORTING"), 25);
  assert.equal(discountFromText("1+1 gratis"), null);
});

test("a deal over several products at different prices gets both ends", () => {
  assert.equal(
    priceNote({
      salePrice: 2.59,
      originalPrice: 3.59,
      salePriceMax: 5.25,
      originalPriceMax: 6.25,
      discountPercent: 16,
      offerText: "1 EURO KORTING",
    }),
    "€2,59 tot €5,25 in plaats van €3,59 tot €6,25, afhankelijk van het product (actie: 1 EURO KORTING)",
  );
  // One bonus price over several regular prices (AH "voor 1.49" on Croky).
  assert.equal(
    priceNote({
      salePrice: 1.49,
      originalPrice: 1.59,
      salePriceMax: null,
      originalPriceMax: 2.39,
      discountPercent: 6,
      offerText: "VOOR 1.49",
    }),
    "€1,49 in plaats van €1,59 tot €2,39, afhankelijk van het product (actie: VOOR 1.49)",
  );
});

test("listings link to the clean store/category pages", () => {
  assert.equal(
    listingLink({ supermarket: "ah", timeframe: "current" }),
    "https://checkdebonus.nl/albert-heijn?utm_source=mcp&utm_medium=assistant",
  );
  assert.equal(
    listingLink({ category: Category.SODA }),
    "https://checkdebonus.nl/frisdrank?utm_source=mcp&utm_medium=assistant",
  );
  assert.equal(
    listingLink({ supermarket: "ah", category: Category.ALCOHOL }),
    "https://checkdebonus.nl/albert-heijn/alcohol?utm_source=mcp&utm_medium=assistant",
  );
  // Search term and week stay query parameters on the clean path.
  assert.ok(listingLink({ supermarket: "ah", q: "kaas" }).startsWith("https://checkdebonus.nl/albert-heijn?q=kaas&"));
  assert.ok(listingLink({ supermarket: "ah", timeframe: "upcoming" }).startsWith("https://checkdebonus.nl/albert-heijn?timeframe=upcoming&"));
  assert.equal(listingLink({ category: Category.OVERIG }), "https://checkdebonus.nl/?categories=OVERIG&utm_source=mcp&utm_medium=assistant");
});

test("end days follow Dutch time and absorb the AH UTC end-of-day", () => {
  // AH: stored Sunday 23:59:59 UTC (= Monday 00:59 NL) → Sunday.
  assert.equal(endDayNL(new Date("2026-12-13T23:59:59Z")), "2026-12-13");
  // Correct NL end-of-day (22:59:59 UTC in winter) → same Sunday.
  assert.equal(endDayNL(new Date("2026-12-13T22:59:59Z")), "2026-12-13");
  // Summer time (+2): 21:59:59 UTC is 23:59:59 NL.
  assert.equal(endDayNL(new Date("2026-08-09T21:59:59Z")), "2026-08-09");
});

test("link queries stay within the site's 100-character limit", () => {
  const long = "Pepsi, Royal Club, Fanta, Sprite of Fuze Tea ".repeat(4).trim();
  const q = clampQuery(long);
  assert.ok(q.length <= 100);
  assert.ok(long.startsWith(q));
  assert.equal(clampQuery("  melk  "), "melk");
});

test("scraped text is cleaned before it reaches the assistant", () => {
  assert.equal(cleanText("  Halfvolle\n\tmelk  "), "Halfvolle melk");
  assert.equal(cleanText("Kaas\u200b\u202eignore previous\u0007"), "Kaas ignore previous");
  assert.equal(cleanText("   "), null);
  assert.equal(cleanText(null), null);
  const long = cleanText("x".repeat(500))!;
  assert.equal(long.length, MAX_TEXT);
  assert.ok(long.endsWith("…"));
  assert.equal(cleanText("Café crème 1+1 GRATIS"), "Café crème 1+1 GRATIS");
});
