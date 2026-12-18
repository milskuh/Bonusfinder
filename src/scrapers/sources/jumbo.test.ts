// Unit tests for the Jumbo scraper's pure helpers. Run with `npm test`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Category } from "@prisma/client";
import { parseDeal } from "../../lib/deal";
import {
  unflattenNuxtData,
  parsePromotions,
  pickPromoTag,
  parseJumboPrice,
  jumboDiscountPercent,
  promotionToOffer,
  parsePromotionProducts,
  wantsDetailPrices,
  pickDetailPrices,
  withDetailPrices,
  addDetailPrices,
  jumboPackSize,
  jumboTileSize,
  withDetailSize,
  type JumboDetailProduct,
  type JumboPromotion,
} from "./jumbo";
import type { ScrapedOffer } from "../types";

// --- devalue unflatten -------------------------------------------------------

test("unflattenNuxtData resolves index references (incl. shared values)", () => {
  // root(0) -> { a: 1, b: 2 }; 1 -> "x"; 2 -> [1, 3]; 3 -> "y"
  // Note b reuses index 1 ("x"), the whole point of the flat form.
  const flat = [{ a: 1, b: 2 }, "x", [1, 3], "y"];
  assert.deepEqual(unflattenNuxtData(flat), { a: "x", b: ["x", "y"] });
});

// --- pickPromoTag ------------------------------------------------------------

test("pickPromoTag skips channel modifiers", () => {
  assert.equal(pickPromoTag([{ text: "4,00 korting" }, { text: "Alleen in de slijterij" }]), "4,00 korting");
  assert.equal(pickPromoTag([{ text: "Alleen online" }, { text: "1+1 gratis" }]), "1+1 gratis");
  assert.equal(pickPromoTag([{ text: "1+1 gratis" }]), "1+1 gratis");
});

test("pickPromoTag returns null when only channel tags are present", () => {
  assert.equal(pickPromoTag([{ text: "Alleen online" }]), null);
  assert.equal(pickPromoTag([]), null);
  assert.equal(pickPromoTag(undefined), null);
});

// --- parseJumboPrice ---------------------------------------------------------

test("parseJumboPrice reads fixed and bundle prices", () => {
  assert.equal(parseJumboPrice("voor 1,99"), 1.99);
  assert.equal(parseJumboPrice("Voor 0,89"), 0.89);
  assert.equal(parseJumboPrice("2 voor 6,00"), 6);
  assert.equal(parseJumboPrice("4 voor 10,00"), 10);
});

test("parseJumboPrice returns null for deals with no single price", () => {
  assert.equal(parseJumboPrice("1+1 gratis"), null);
  assert.equal(parseJumboPrice("2+1 gratis"), null);
  assert.equal(parseJumboPrice("25% korting"), null);
  assert.equal(parseJumboPrice("1,00 korting"), null);
  assert.equal(parseJumboPrice("2e halve prijs"), null);
  assert.equal(parseJumboPrice(null), null);
});

// --- promotionToOffer --------------------------------------------------------

const base: JumboPromotion = {
  __typename: "Promotion",
  id: "3018893",
  title: "Alle Pampers",
  group: "Week",
  active: true,
  hidden: false,
  image: "https://www.jumbo.com/img/pampers.png",
  url: "/aanbiedingen/alle-pampers/3018893",
  start: { iso: "2026-07-29T00:01:00+02:00" },
  end: { iso: "2026-08-11T23:59:59+02:00" },
  tags: [{ text: "1+1 gratis" }],
};

test("promotionToOffer maps a multi-buy tile (no fabricated price)", () => {
  const offer = promotionToOffer(base)!;
  assert.equal(offer.name, "Alle Pampers");
  assert.equal(offer.offerText, "1+1 gratis");
  assert.equal(offer.salePrice, null);
  assert.equal(offer.originalPrice, null);
  assert.equal(offer.discountPercent, null);
  assert.equal(offer.category, Category.BABY_KIND); // "pampers" keyword
  assert.equal(offer.deepLink, "https://www.jumbo.com/aanbiedingen/alle-pampers/3018893");
  assert.equal(offer.imageUrl, "https://www.jumbo.com/img/pampers.png");
  assert.equal(offer.validFrom.toISOString().slice(0, 10), "2026-07-28"); // 00:01 +02:00 → 22:01Z prev day
  assert.equal(offer.validUntil.toISOString().slice(0, 10), "2026-08-11");
});

test("promotionToOffer uses the url slug as a category hint", () => {
  // Title alone has no keyword; the deep-link slug ("wasmiddel") supplies it.
  const offer = promotionToOffer({
    ...base,
    title: "Alle Robijn",
    url: "/aanbiedingen/alle-robijn-wasmiddel/3018832",
  })!;
  assert.equal(offer.category, Category.HUISHOUDEN);
});

test("promotionToOffer sets salePrice for a fixed-price tag", () => {
  const offer = promotionToOffer({ ...base, tags: [{ text: "voor 1,99" }] })!;
  assert.equal(offer.salePrice, 1.99);
  assert.equal(offer.offerText, "voor 1,99");
  assert.equal(offer.originalPrice, null);
});

test("promotionToOffer sets the bundle price for N-voor-P", () => {
  const offer = promotionToOffer({ ...base, tags: [{ text: "2 voor 6,00" }] })!;
  assert.equal(offer.salePrice, 6);
  assert.equal(offer.offerText, "2 voor 6,00");
});

test("promotionToOffer skips season-long, inactive, hidden, and deal-less tiles", () => {
  assert.equal(promotionToOffer({ ...base, group: "Seizoen" }), null);
  assert.equal(promotionToOffer({ ...base, active: false }), null);
  assert.equal(promotionToOffer({ ...base, hidden: true }), null);
  assert.equal(promotionToOffer({ ...base, tags: [{ text: "Alleen online" }] }), null);
  assert.equal(promotionToOffer({ ...base, title: "  " }), null);
});

test("promotionToOffer falls back to a 7-day window when dates are missing", () => {
  const today = new Date("2026-07-30T12:00:00Z");
  const offer = promotionToOffer({ ...base, start: null, end: null }, today)!;
  assert.equal(offer.validFrom.getTime(), today.getTime());
  assert.equal(offer.validUntil.getTime(), today.getTime() + 7 * 864e5);
});

// --- jumboDiscountPercent ----------------------------------------------------

test("jumboDiscountPercent reads the percentage a tag states", () => {
  assert.equal(jumboDiscountPercent("25% korting"), 25);
  assert.equal(jumboDiscountPercent("50% korting", "Per verpakking"), 50);
  assert.equal(jumboDiscountPercent("10% korting", "Verpakking 10x 20 stuks"), 10);
});

test("jumboDiscountPercent is null for deals that state no percentage", () => {
  for (const tag of ["1+1 gratis", "2 voor 5,00", "2e halve prijs", "4,00 korting", "voor 1,99", "1,59 per 100 gram", "OP=OP"]) {
    assert.equal(jumboDiscountPercent(tag), null, tag);
  }
  assert.equal(jumboDiscountPercent(null), null);
});

test("jumboDiscountPercent is null when the subtitle asks for a minimum spend", () => {
  const subtitle =
    "Kies bij aankoop vanaf 50 euro bij je online boodschappen één spel naar keuze met 50% korting";
  assert.equal(jumboDiscountPercent("50% korting", subtitle), null);
  // A pack size or exception in the subtitle is no condition.
  assert.equal(jumboDiscountPercent("25% korting", "Alle flessen à 500-700 ml"), 25);
  assert.equal(jumboDiscountPercent("25% korting", "M.u.v. Alcoholhoudende kratten en gekoelde bieren"), 25);
});

// --- A real payload, 13 December 2026 ----------------------------------------

// Promotions copied from jumbo.com/aanbiedingen/nu on 13 December 2026 (only
// the fields promotionToOffer reads; values unchanged). That day 0 of the 160
// Jumbo offers on checkdebonus.nl had a discountPercent.
const PROMOTIONS_2026_12_13: JumboPromotion[] = [
  {"__typename":"Promotion","id":"3023671","title":"Jumbo aardappelen","subtitle":"Zak 1,5 kilo","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2050/Weekaanbiedingen-Week-50_73.png","url":"/aanbiedingen/jumbo-aardappelen/3023671","start":{"iso":"2026-12-09T00:01:00+01:00"},"end":{"iso":"2026-12-13T23:59:59+01:00"},"tags":[{"text":"25% korting","inverse":false}]},
  {"__typename":"Promotion","id":"3023588","title":"Alle Malt Whiskies","subtitle":"Alle flessen à 500-700 ml","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2051/Weekaanbiedingen-Week-51_77.png","url":"/aanbiedingen/alle-malt-whiskies/3023588","start":{"iso":"2026-12-14T00:01:00+01:00"},"end":{"iso":"2026-12-20T23:59:59+01:00"},"tags":[{"text":"25% korting","inverse":false},{"text":"Alleen in de slijterij","inverse":true}]},
  {"__typename":"Promotion","id":"wa45_spellen","title":"Samen spellen spelen","subtitle":"Kies bij aankoop vanaf 50 euro bij je online boodschappen één spel naar keuze met 50% korting","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Marketing/Spellen/Spellen-1.png","url":"/aanbiedingen/samen-spellen-spelen/wa45_spellen","start":{"iso":"2026-11-04T00:01:00+01:00"},"end":{"iso":"2027-01-05T23:59:00+01:00"},"tags":[{"text":"50% korting","inverse":false},{"text":"Online spellen spelen","inverse":true}]},
  {"__typename":"Promotion","id":"3023335","title":"Douwe Egberts en L'OR","subtitle":"Verpakking 10x 20 stuks","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Omdozen/DE-Lor.png","url":"/aanbiedingen/douwe-egberts-en-lor/3023335","start":{"iso":"2026-12-02T00:01:00+01:00"},"end":{"iso":"2026-12-27T23:59:59+01:00"},"tags":[{"text":"10% korting","inverse":false},{"text":"Alleen online","inverse":true}]},
  {"__typename":"Promotion","id":"3023122","title":"Alle Häagen-Dazs","subtitle":"Per verpakking","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2049/Weekaanbiedingen-Week-49_28.png","url":"/aanbiedingen/alle-haagen-dazs/3023122","start":{"iso":"2026-12-02T00:01:00+01:00"},"end":{"iso":"2026-12-13T23:59:59+01:00"},"tags":[{"text":"50% korting","inverse":false}]},
  {"__typename":"Promotion","id":"3023466","title":"Alle Hertog","subtitle":null,"group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2051/Weekaanbiedingen-Week-51_31.png","url":"/aanbiedingen/alle-hertog/3023466","start":{"iso":"2026-12-14T00:01:00+01:00"},"end":{"iso":"2026-12-20T23:59:59+01:00"},"tags":[{"text":"1+1 gratis","inverse":false}]},
  {"__typename":"Promotion","id":"3016885","title":"Kipreepjes of flakes","subtitle":null,"group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Kies%20en%20Mix/km_kipreepjes.png","url":"/aanbiedingen/kipreepjes-of-flakes/3016885","start":{"iso":"2026-05-04T00:01:00+02:00"},"end":{"iso":"2027-01-05T23:59:59+01:00"},"tags":[{"text":"2 voor 5,00","inverse":false}]},
  {"__typename":"Promotion","id":"3023493","title":"Mezzacorona","subtitle":"Alle flessen à 750 ml<br />Land van herkomst: Italië","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2051/Weekaanbiedingen-Week-51_78.png","url":"/aanbiedingen/mezzacorona/3023493","start":{"iso":"2026-12-14T00:01:00+01:00"},"end":{"iso":"2026-12-20T23:59:59+01:00"},"tags":[{"text":"2e halve prijs","inverse":false}]},
  {"__typename":"Promotion","id":"3023606","title":"Glen Talloch Whisky, Esbjaerg Vodka of Old Captain Rum","subtitle":"Fles 1 liter","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2051/Weekaanbiedingen-Week-51_58.png","url":"/aanbiedingen/glen-talloch-whisky-esbjaerg-vodka-of-old-captain-rum/3023606","start":{"iso":"2026-12-14T00:01:00+01:00"},"end":{"iso":"2026-12-20T23:59:59+01:00"},"tags":[{"text":"4,00 korting","inverse":false},{"text":"Alleen in de slijterij","inverse":true}]},
  {"__typename":"Promotion","id":"3023242","title":"Sukadelappen","subtitle":"Schaal circa 525 gram, per 100 gram","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2050/Weekaanbiedingen-Week-50_90.png","url":"/aanbiedingen/sukadelappen/3023242","start":{"iso":"2026-12-09T00:01:00+01:00"},"end":{"iso":"2026-12-13T23:59:59+01:00"},"tags":[{"text":"1,59 per 100 gram","inverse":false}]},
  {"__typename":"Promotion","id":"3018455","title":"Neutral","subtitle":"Diverse grootverpakkingen","group":"Seizoen","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2025/Omdozen/Neutral.png","url":"/aanbiedingen/neutral/3018455","start":{"iso":"2026-06-17T00:01:00+02:00"},"end":{"iso":"2026-12-29T23:59:59+01:00"},"tags":[{"text":"30% korting","inverse":false},{"text":"Alleen online","inverse":true}]},
];

/**
 * A page holding `data` the way jumbo.com sends it: Nuxt's devalue form (every
 * object field and array element an index into one flat array), behind the
 * same ["ShallowReactive", 1] head.
 */
function nuxtPayload(data: unknown): string {
  const flat: unknown[] = [["ShallowReactive", 1]];
  const put = (value: unknown): number => {
    const index = flat.length;
    flat.push(null);
    flat[index] =
      value === null || typeof value !== "object"
        ? value
        : Array.isArray(value)
          ? value.map(put)
          : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, put(v)]));
    return index;
  };
  put({ data });
  return `<html><script type="application/json" data-nuxt-data="nuxt-app" data-ssr="true" id="__NUXT_DATA__">${JSON.stringify(flat)}</script></html>`;
}

/** The offers page, with `promotions` under the same path as on the live page. */
const nuxtPage = (promotions: JumboPromotion[]): string =>
  nuxtPayload({ nuTab: { activeTab: { runtimes: [{ sections: [{ promotions }] }] } } });

const today = new Date("2026-12-13T12:00:00+01:00");
const offersByName = () =>
  new Map(
    parsePromotions(nuxtPage(PROMOTIONS_2026_12_13))
      .map((p) => promotionToOffer(p, today))
      .filter((o) => o != null)
      .map((o) => [o.name, o]),
  );

test("real payload: every promotion is found, the season tile is left out", () => {
  assert.equal(parsePromotions(nuxtPage(PROMOTIONS_2026_12_13)).length, 11);
  const offers = offersByName();
  assert.equal(offers.size, 10);
  assert.equal(offers.has("Neutral"), false); // "Seizoen", 30% korting
});

test("real payload: a percentage tag becomes discountPercent, with no price", () => {
  const offers = offersByName();
  const expected: [string, number][] = [
    ["Jumbo aardappelen", 25],
    ["Alle Malt Whiskies", 25], // the "Alleen in de slijterij" tag is skipped
    ["Douwe Egberts en L'OR", 10], // the "Alleen online" tag is skipped
    ["Alle Häagen-Dazs", 50],
  ];
  for (const [name, percent] of expected) {
    const o = offers.get(name)!;
    assert.equal(o.discountPercent, percent, name);
    assert.equal(o.offerText, `${percent}% korting`, name);
    assert.equal(o.salePrice, null, name); // the overview has no price for it
    assert.equal(o.originalPrice, null, name);
  }
});

test("real payload: a minimum-spend deal keeps its text but no percentage", () => {
  const o = offersByName().get("Samen spellen spelen")!;
  assert.equal(o.offerText, "50% korting");
  assert.equal(o.discountPercent, null);
});

test("real payload: deals that state no percentage stay as they were", () => {
  const offers = offersByName();
  const expected: [string, string, number | null][] = [
    ["Alle Hertog", "1+1 gratis", null],
    ["Kipreepjes of flakes", "2 voor 5,00", 5],
    ["Mezzacorona", "2e halve prijs", null],
    ["Glen Talloch Whisky, Esbjaerg Vodka of Old Captain Rum", "4,00 korting", null],
    ["Sukadelappen", "1,59 per 100 gram", null],
  ];
  for (const [name, offerText, salePrice] of expected) {
    const o = offers.get(name)!;
    assert.equal(o.offerText, offerText, name);
    assert.equal(o.salePrice, salePrice, name);
    assert.equal(o.originalPrice, null, name);
    assert.equal(o.discountPercent, null, name);
  }
});

test("real payload: discountPercent agrees with the deal persist.ts reads from the text", () => {
  // persist.ts stores parseDeal's kind and itemPrice next to discountPercent, and
  // the MCP server falls back to the text's percentage when discountPercent is
  // null: both must give the same number, so a deal is never counted twice.
  for (const o of offersByName().values()) {
    if (o.discountPercent == null) continue;
    const deal = parseDeal(o.offerText, o.salePrice);
    assert.equal(deal.kind, "percent_off", o.name);
    assert.equal(deal.kind === "percent_off" && deal.percent, o.discountPercent, o.name);
    assert.equal(deal.itemPrice, null, o.name);
  }
});

// --- Promotion detail pages: prices --------------------------------------------

// Five more tiles from the same offers page, for deals whose detail pages were
// saved (values unchanged).
const MORE_PROMOTIONS_2026_12_13: JumboPromotion[] = [
  {"__typename":"Promotion","id":"3023554","title":"Tyrrells","subtitle":"Alle zakken à 150 gram, per zak","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2051/Weekaanbiedingen-Week-51_88.png","url":"/aanbiedingen/tyrrells/3023554","start":{"iso":"2026-12-14T00:01:00+01:00"},"end":{"iso":"2026-12-20T23:59:59+01:00"},"tags":[{"text":"voor 1,99","inverse":false}]},
  {"__typename":"Promotion","id":"3023368","title":"Red Bull Editions","subtitle":"Tray blikken à 12x250ml","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Omdozen/Redbull_cherry.png","url":"/aanbiedingen/red-bull-editions/3023368","start":{"iso":"2026-12-02T00:01:00+01:00"},"end":{"iso":"2026-12-27T23:59:59+01:00"},"tags":[{"text":"voor 14,95","inverse":false},{"text":"Alleen online","inverse":true}]},
  {"__typename":"Promotion","id":"3023604","title":"Pils van Grolsch, Peroni, Bavaria of Alfa","subtitle":"M.u.v. Alcoholhoudende kratten en gekoelde bieren","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2051/Weekaanbiedingen-Week-51_83.png","url":"/aanbiedingen/pils-van-grolsch-peroni-bavaria-of-alfa/3023604","start":{"iso":"2026-12-14T00:01:00+01:00"},"end":{"iso":"2026-12-20T23:59:59+01:00"},"tags":[{"text":"25% korting","inverse":false}]},
  {"__typename":"Promotion","id":"3023309","title":"Alle gesneden Jumbo maaltijdpakketten","subtitle":"Per pakket","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2050/Weekaanbiedingen-Week-50_20.png","url":"/aanbiedingen/alle-gesneden-jumbo-maaltijdpakketten/3023309","start":{"iso":"2026-12-09T00:01:00+01:00"},"end":{"iso":"2026-12-13T23:59:59+01:00"},"tags":[{"text":"1,50 korting","inverse":false}]},
  {"__typename":"Promotion","id":"3023139","title":"Orbea Bubbels","subtitle":"Fles 750 ml <br />Land van herkomst: Italië","group":"Week","active":true,"hidden":false,"image":"https://www.jumbo.com/INTERSHOP/static/WFS/Jumbo-Grocery-Site/-/Jumbo-Grocery/nl_NL/Images_Aanbiedingen/2026/Weekaanbiedingen/Week%2050/Weekaanbiedingen-Week-50_59.png","url":"/aanbiedingen/orbea-bubbels/3023139","start":{"iso":"2026-12-09T00:01:00+01:00"},"end":{"iso":"2026-12-13T23:59:59+01:00"},"tags":[{"text":"1,00 korting","inverse":false}]},
];

/** [sku, title, in stock online, regular price, promo price] in cents. */
type ProductRow = [string, string, boolean, number, number | null];

// The products on eight real detail pages (13 December 2026), by promotion id,
// in page order, cut down to the fields we read. Products in more than one
// promotion are among them: on the Grolsch page several are also in 3023140.
const DETAIL_PRODUCTS_2026_12_13: Record<string, ProductRow[]> = {
  "3023554": [
    ["506861ZK","Tyrrells Mature Cheddar & Chive Chips 150 g",true,299,199],
    ["423754ZK","Tyrrells Slow-Cooked Crisps Simply Sea Salted 150 g",true,299,199],
    ["748151ZK","Tyrrells Slow-Cooked Crisps Black Garlic & Sour Cream 150 g",true,299,199],
    ["746332ZK","Tyrrells Slow-Cooked Crisps Roast Chicken & Caramelised Onion Seasoning 150 g",true,299,199],
    ["216440STK","Tyrrell's Slow-Cooked Crisps Truffle & Sea Salt Seasoning 150 g",true,299,199],
    ["423755ZK","Tyrrells Sea Salt & Cider Vinegar 150 g",true,299,199],
    ["423756ZK","Tyrrells Sweet Chilli & Red Pepper Chips 150 g",true,299,199],
  ],
  "3023368": [
    ["539067TRL","Red Bull Energy Drink Watermeloensmaak The Red Edition 12 x 250 ml",true,1869,1495],
    ["738378TRL","Red Bull Energy Drink Sugar Free Ice Edition - 12 x 250ML",true,1869,1495],
    ["539070TRL","Red Bull Energy Drink Bosbessmaak The Blue Edition 250 ml",true,1869,1495],
    ["763391TRL","Red Bull Cherry Edition 250ML",true,1869,1495],
    ["555551TRL","Red Bull Energy Drink Abrikoos-Aardbeismaak The Apricot Edition 250 ml",true,1869,1495],
    ["699715TRL","Red Bull Energy Drink White Peach 250ML",true,1869,1495],
  ],
  "3023604": [
    ["538303PAK","Bavaria - Pilsener - Blik - 6 x 330ML",true,599,449],
    ["168537DS","Grolsch Premium Pilsner Beugelflessen 4 x 450ml",true,539,404],
    ["538301PAK","Bavaria - 0.0% Alcoholvrij - Blik Voordeelpack - 7+1 - 8 x 330ML",false,699,524],
    ["604147DS","Peroni - Nastro Azzurro - Fles -  6 x 330ML",true,699,524],
    ["536536PAK","Bavaria 0.0% Alc. Vol. Bier Blikken 6 x 330 ml",true,599,449],
    ["538512BLK","Alfa Edel Pils Premium Dutch Lager Blik 50 cl",true,139,104],
    ["558726TRA","Bavaria - Pils - Tray - 24 x 500ML",true,3049,2286],
    ["619837DS","Grolsch - Pils - Fles - 6 x 300ML",true,519,389],
    ["536535PAK","Grolsch - 0.0% Alcoholvrij - Blik - 6 x 330ML",true,599,449],
    ["536739PAK","Grolsch - Premium Pilsner - Blik - 6 x 500ML",true,849,636],
    ["538510DS","Alfa Edel Pils Blikken 6 x 33 cl",true,649,486],
    ["731378DS","Peroni Nastro Azzurro 6 x 330ML",true,899,674],
    ["501929DS","Alfa Fles 6x30cl",false,529,396],
    ["181021PAK","Grolsch Alcoholvrij Bier 0.0 Fles 6 x 300ml",true,499,374],
    ["391716KRT","Grolsch - 0.0% Alcoholvrij - Krat - 24 x 300ML",true,1895,1421],
    ["684807DS","Bavaria Original 0.0% 6x300ML",true,529,396],
    ["538517PAK","Bavaria - Pilsener - Blik - 12 x 330ML",true,1099,824],
    ["583696PAK","Bavaria - Pilsener - Blik - 6 x 500ML",true,769,576],
    ["536551PAK","Grolsch - Premium Pilsner - Blik - 6 x 330ML",true,619,464],
    ["604148DS","Peroni - Nastro Azzurro - 0,0% Alcoholvrij - Fles - 6 x 330ML",true,679,509],
  ],
  "3023122": [
    ["523477CUP","Häagen-Dazs Belgian Chocolate 460ml",true,745,372],
    ["455663BKR","Häagen-Dazs Macadamia Nut Brittle 460ml",true,745,372],
    ["455662BKR","Häagen-Dazs Salted Caramel 460 ml",true,745,372],
  ],
  "3023309": [
    ["777130BAK","Jumbo Korean Wok Verspakket 2-3 Personen",true,649,499],
    ["520545PAK","Jumbo Pad Thai Gesneden Verspakket 2-3 Personen",true,649,499],
    ["777133BAK","Jumbo Kastanje Champignon Risotto Verspakket 2 Personen",true,599,449],
    ["736246DS","Jumbo Pittige Jambalaya Gesneden Verspakket 2-3 Personen",false,649,499],
    ["777134BAK","Jumbo Flammkuchen Pompoen Verspakket 2-3 Personen",false,649,499],
    ["781724BAK","Jumbo Beef Teriyaki Gesneden Verspakket 2-3 Personen",true,699,549],
    ["673776DS","Jumbo Gesneden Verspakket Krokante Kip Wrap 4 Personen",true,699,549],
    ["484489DS","Jumbo Curry Madras Verspakket 2-3 Personen",true,649,499],
    ["779327DS","Jumbo Pita Gyros Verspakket 2-3 Personen",true,649,499],
    ["622432DS","Jumbo Gnocchi Truffelsmaak Verspakket 2-3 Personen",true,649,499],
    ["484496DS","Jumbo Mexicaanse Nacho Ovenschotel Verspakket 2-3 Personen",true,649,499],
    ["777088BAK","Jumbo Lasagnette uit de Pan Verspakket 4 Personen",true,699,549],
    ["582252DS","Jumbo Satépannetje Gesneden Verspakket 4 Personen",true,699,549],
    ["779329PAK","Jumbo Nasi Goreng Verspakket 2-3 Personen",true,649,499],
    ["669114DS","Jumbo Pasta Pesto Verspakket 2-3 Personen",true,649,499],
    ["777131DS","Jumbo Pasta Pompoen met Pesto Verspakket 2-3 Personen",false,649,499],
    ["709930DS","Jumbo Kip Zoetzuur Verspakket 2-3 Personen",true,649,499],
    ["673775DS","Jumbo Bami Goreng Verspakket 4 Personen",true,699,549],
  ],
  "3023139": [
    ["210073FLS","Orbea - Prosecco - Frizzante - 750ML",true,599,499],
    ["649777FLS","Orbea - Sparkling Bianco - Alcoholvrij 0,0% - 750ML",true,499,399],
    ["578301FLS","Orbea - Vino Frizzante - 750ML",true,499,399],
  ],
  "3023671": [
    ["698454ZK","Jumbo Aardappelen van Goede Aarde 1,5 kg",false,249,186],
    ["770800ZK","Jumbo Aardappelen van Goede Aarde 1 kg",true,199,149],
  ],
  "3016885": [
    ["795063TRA","Jumbo Kipreepjes Kebab 135 g",true,289,null],
    ["701488TRA","Jumbo Voorgegaard Kipreepjes BBQ 135 g",false,289,null],
    ["795293TRA","Jumbo Kipfiletreepjes Ketjap 135 g",true,289,null],
    ["797949TRA","Jumbo Kipfiletreepjes Gemarineerd 135 g",true,289,null],
    ["701658TRA","Jumbo Kipflakes Kebab 145 g",false,250,null],
    ["742856TRA","Jumbo Kipfiletreepjes Voorgegaard 135 g",false,289,null],
    ["795295TRA","Jumbo Gerookte Kipfiletreepjes 120 g",true,289,null],
    ["795298TRA","Jumbo Kipreepjes Italiaanse Stijl 135 g",true,289,null],
    ["795443TRA","Jumbo Kipreepjes BBQ Stijl 135 g",true,289,null],
    ["701489TRA","Jumbo Voorgegaard Kipreepjes Mexicaanse Stijl 135 g",false,289,null],
    ["722287DS","Vergrill Kipfiletreepjes Gerookt 120 g",false,289,null],
    ["795064TRA","Jumbo Kipreepjes Mexicaanse Stijl 135 g",true,289,null],
    ["701487TRA","Jumbo Kipreepjes Italiaanse Stijl 135 g",false,289,null],
    ["752802TRA","Jumbo Kebab Voorgegaard en Gekruid 135 g",false,289,null],
  ],
};

const products = (rows: ProductRow[]): JumboDetailProduct[] =>
  rows.map(([sku, title, isAvailable, price, promoPrice]) => ({
    sku,
    title,
    availability: { isAvailable },
    price: { price, promoPrice },
  }));

/** A detail page as jumbo.com sends it: the promotion plus its product list. */
const detailPage = (id: string): string =>
  nuxtPayload({
    [`promotion-detail:${id}`]: { id },
    [`promotion-products:${id}`]: { products: products(DETAIL_PRODUCTS_2026_12_13[id]) },
  });

const tile = (id: string): JumboPromotion => {
  const promo = [...PROMOTIONS_2026_12_13, ...MORE_PROMOTIONS_2026_12_13].find((p) => p.id === id);
  assert.ok(promo, id);
  return promo;
};
const tagOf = (id: string) => pickPromoTag(tile(id).tags);

test("detail page: the products are read from promotion-products:<id>", () => {
  const list = parsePromotionProducts(detailPage("3023554"), "3023554");
  assert.equal(list?.length, 7);
  assert.equal(list?.[0].sku, "506861ZK");
  assert.deepEqual(list?.[0].price, { price: 299, promoPrice: 199 });
  assert.equal(parsePromotionProducts(detailPage("3023554"), "3023555"), null);
  assert.throws(() => parsePromotionProducts("<html></html>", "3023554"), /__NUXT_DATA__/);
});

test("wantsDetailPrices: a fixed price, a percentage or an amount off, nothing else", () => {
  const wanted = [...PROMOTIONS_2026_12_13, ...MORE_PROMOTIONS_2026_12_13]
    .filter((p) => p.group === "Week" && wantsDetailPrices(p))
    .map((p) => `${p.title} | ${pickPromoTag(p.tags)}`);
  assert.deepEqual(wanted, [
    "Jumbo aardappelen | 25% korting",
    "Douwe Egberts en L'OR | 10% korting",
    "Alle Häagen-Dazs | 50% korting",
    "Tyrrells | voor 1,99",
    "Red Bull Editions | voor 14,95",
    "Pils van Grolsch, Peroni, Bavaria of Alfa | 25% korting",
    "Alle gesneden Jumbo maaltijdpakketten | 1,50 korting",
    "Orbea Bubbels | 1,00 korting",
  ]);
  // Left out: liquor store only (Malt Whiskies, Glen Talloch: no products on the
  // page), a minimum spend (spellen), multi-buys (Hertog, Kipreepjes,
  // Mezzacorona: no promo price on the page), a price per weight (Sukadelappen).
  for (const id of ["3023588", "3023606", "wa45_spellen", "3023466", "3016885", "3023493", "3023242"]) {
    assert.equal(wantsDetailPrices(tile(id)), false, id);
  }
});

test("pickDetailPrices on real detail pages: the lowest promo price, with its own regular price", () => {
  const pick = (id: string) => pickDetailPrices(tagOf(id), products(DETAIL_PRODUCTS_2026_12_13[id]));
  assert.deepEqual(pick("3023554"), { salePrice: 1.99, originalPrice: 2.99 }); // voor 1,99
  assert.deepEqual(pick("3023368"), { salePrice: 14.95, originalPrice: 18.69 }); // voor 14,95
  assert.deepEqual(pick("3023604"), { salePrice: 1.04, originalPrice: 1.39 }); // 25%: Alfa blik 50 cl
  assert.deepEqual(pick("3023122"), { salePrice: 3.72, originalPrice: 7.45 }); // 50%, rounded down
  assert.deepEqual(pick("3023309"), { salePrice: 4.49, originalPrice: 5.99 }); // 1,50 korting
  assert.deepEqual(pick("3023139"), { salePrice: 3.99, originalPrice: 4.99 }); // 1,00 korting
  // The 1,5 kg bag (2,49 → 1,86) is out of the online range; the 1 kg bag is not.
  assert.deepEqual(pick("3023671"), { salePrice: 1.49, originalPrice: 1.99 }); // 25%
  // "2 voor 5,00": the page has regular prices only, and a set is no one item.
  assert.equal(pick("3016885"), null);
});

test("pickDetailPrices: a promo price that is not this deal's is never used", () => {
  const rows = (id: string) => products(DETAIL_PRODUCTS_2026_12_13[id]);
  assert.equal(pickDetailPrices("voor 1,79", rows("3023554")), null);
  assert.equal(pickDetailPrices("20% korting", rows("3023604")), null);
  assert.equal(pickDetailPrices("1,00 korting", rows("3023309")), null);
  assert.equal(pickDetailPrices("1+1 gratis", rows("3023554")), null);
  // One odd product among the right ones is passed over.
  const grolsch = rows("3023604");
  grolsch.push({ sku: "x", title: "x", availability: { isAvailable: true }, price: { price: 139, promoPrice: 99 } });
  assert.deepEqual(pickDetailPrices("25% korting", grolsch), { salePrice: 1.04, originalPrice: 1.39 });
});

test("pickDetailPrices: out of stock and placeholders never count; a tie takes the lower regular price", () => {
  const product = (isAvailable: boolean, price: number, promoPrice: number | null, title = "p") => ({
    sku: title,
    title,
    availability: { isAvailable },
    price: { price, promoPrice },
  });
  assert.deepEqual(
    pickDetailPrices("voor 1,99", [product(true, 299, 199), product(true, 249, 199), product(false, 219, 199)]),
    { salePrice: 1.99, originalPrice: 2.49 },
  );
  assert.equal(pickDetailPrices("voor 0,02", [product(false, 2, null, "__MISSING_PRODUCT__")]), null);
  assert.equal(pickDetailPrices("25% korting", []), null);
});

test("withDetailPrices: a fixed price or amount off gets its percentage from the pair; a stated one stays", () => {
  const offerFor = (id: string): ScrapedOffer => {
    const offer = promotionToOffer(tile(id), today);
    assert.ok(offer, id);
    const prices = pickDetailPrices(offer.offerText, products(DETAIL_PRODUCTS_2026_12_13[id]));
    assert.ok(prices, id);
    return withDetailPrices(offer, prices);
  };
  const shown = (o: ScrapedOffer) => [o.salePrice, o.originalPrice, o.discountPercent];
  assert.deepEqual(shown(offerFor("3023554")), [1.99, 2.99, 33]); // voor 1,99
  assert.deepEqual(shown(offerFor("3023368")), [14.95, 18.69, 20]); // voor 14,95
  assert.deepEqual(shown(offerFor("3023604")), [1.04, 1.39, 25]); // Jumbo's 25%
  assert.deepEqual(shown(offerFor("3023122")), [3.72, 7.45, 50]); // Jumbo's 50%
  assert.deepEqual(shown(offerFor("3023309")), [4.49, 5.99, 25]); // 1,50 off 5,99
  assert.deepEqual(shown(offerFor("3023139")), [3.99, 4.99, 20]); // 1,00 off 4,99
  // The site reads the sale price as one item's price after the deal: nothing
  // is taken off twice.
  for (const id of ["3023554", "3023368", "3023604", "3023122", "3023309", "3023139"]) {
    const o = offerFor(id);
    const deal = parseDeal(o.offerText, o.salePrice);
    assert.equal(deal.minQuantity, 1, id);
    assert.equal(deal.itemPrice, o.salePrice, id);
  }
});

const allEntries = () =>
  [...PROMOTIONS_2026_12_13, ...MORE_PROMOTIONS_2026_12_13]
    .map((promo) => ({ promo, offer: promotionToOffer(promo, today) }))
    .filter((e): e is { promo: JumboPromotion; offer: ScrapedOffer } => e.offer != null);

test("addDetailPrices: only the wanted pages are fetched; every offer comes back, in order", async () => {
  const entries = allEntries();
  const fetched: string[] = [];
  const run = await addDetailPrices(
    entries,
    async (url) => {
      fetched.push(url);
      const id = url.split("/").pop()!;
      if (!DETAIL_PRODUCTS_2026_12_13[id]) throw new Error(`GET ${url} → 404`);
      return detailPage(id);
    },
    { delayMs: 0 },
  );
  assert.equal(fetched.length, 8);
  assert.ok(fetched.includes("https://www.jumbo.com/aanbiedingen/tyrrells/3023554"));
  assert.deepEqual(
    { wanted: run.wanted, priced: run.priced, failed: run.failed, skipped: run.skipped },
    { wanted: 8, priced: 7, failed: 1, skipped: 0 }, // Douwe Egberts: page not saved
  );
  assert.deepEqual(
    run.offers.map((o) => o.name),
    entries.map((e) => e.offer.name),
  );
  const byName = new Map(run.offers.map((o) => [o.name, o]));
  assert.equal(byName.get("Tyrrells")?.originalPrice, 2.99);
  assert.equal(byName.get("Douwe Egberts en L'OR")?.originalPrice, null);
  assert.equal(byName.get("Douwe Egberts en L'OR")?.discountPercent, 10);
  assert.equal(byName.get("Alle Hertog")?.salePrice, null);
});

test("addDetailPrices: failing pages leave the offers as they were, and stop after five in a row", async () => {
  const entries = allEntries();
  let calls = 0;
  const run = await addDetailPrices(
    entries,
    async () => {
      calls++;
      throw new Error("timeout");
    },
    { delayMs: 0 },
  );
  assert.equal(calls, 5);
  assert.deepEqual(
    { wanted: run.wanted, priced: run.priced, failed: run.failed, skipped: run.skipped },
    { wanted: 8, priced: 0, failed: 5, skipped: 3 },
  );
  assert.deepEqual(run.offers, entries.map((e) => e.offer));

  // A page without a product list counts as failed, too.
  const empty = await addDetailPrices(entries, async () => nuxtPayload({}), { delayMs: 0 });
  assert.equal(empty.failed, 5);
  // Out of time: nothing is fetched.
  const late = await addDetailPrices(entries, async () => assert.fail("fetched"), { delayMs: 0, budgetMs: -1 });
  assert.equal(late.skipped, 8);
});

// --- Pack size -----------------------------------------------------------------

/** A promotion and its products as jumbo.com showed them (fixtures/jumbo-size.json). */
interface SizeCase {
  id?: string;
  title: string;
  subtitle: string | null;
  tag: string;
  products: (JumboDetailProduct & { pricePerUnit: { price: number; unit: string } | null })[];
}

// Real promotions and their promotion pages, 18 December 2026, cut down to the
// fields these tests read.
const SIZE_CASES: Record<string, SizeCase> = JSON.parse(
  readFileSync(join(__dirname, "fixtures", "jumbo-size.json"), "utf8"),
);
const sizeCase = (name: string): SizeCase => {
  const c = SIZE_CASES[name];
  assert.ok(c, name);
  return c;
};
const packSize = (name: string, withPage = true) => {
  const c = sizeCase(name);
  return jumboPackSize(c.subtitle, withPage ? c.products : null);
};
const packTile = (c: SizeCase): JumboPromotion => ({
  __typename: "Promotion",
  id: c.id,
  title: c.title,
  subtitle: c.subtitle,
  group: "Week",
  active: true,
  hidden: false,
  url: `/aanbiedingen/promotie/${c.id}`,
  tags: [{ text: c.tag }],
});
const sz = (contentAmount: number, contentUnit: "kg" | "l" | "stuk") => ({ contentAmount, contentUnit });

test("pack size: one size on the tile, and the same on the page", () => {
  assert.deepEqual(packSize("spruiten", false), sz(0.5, "kg")); // "Zak 500 gram"
  assert.deepEqual(packSize("spruiten"), sz(0.5, "kg")); // product "500 G"
  const offer = promotionToOffer(packTile(sizeCase("spruiten")), today);
  assert.equal(offer?.contentAmount, 0.5);
  assert.equal(offer?.contentUnit, "kg");
  assert.equal(offer?.description, "Zak 500 gram"); // the subtitle stays the description
});

test("pack size: only on the promotion page", () => {
  assert.equal(sizeCase("feeststol").subtitle, null);
  assert.equal(packSize("feeststol", false), null);
  assert.deepEqual(packSize("feeststol"), sz(0.75, "kg")); // product "750 g"
});

test("pack size: many products with one size", () => {
  // Fanta, Sprite of Fernandes: "Alle flessen à 1,5 liter", 13 products "1.5 L".
  assert.deepEqual(packSize("fanta", false), sz(1.5, "l"));
  assert.deepEqual(packSize("fanta"), sz(1.5, "l"));
  // Appelsientje: "Alle pakken à 1 liter"; products without a size label do not
  // contradict it.
  assert.ok(sizeCase("appelsientje").products.some((p) => p.subtitle == null));
  assert.deepEqual(packSize("appelsientje"), sz(1, "l"));
  // Magere kwark: the tile names an exclusion ("M.u.v. Naturel"), so it gives no
  // size; the four products on the page are all "500 g".
  assert.equal(packSize("kwark", false), null);
  assert.deepEqual(packSize("kwark"), sz(0.5, "kg"));
});

test("pack size: many products in several sizes give none", () => {
  // Stegeman droge worst: "Alle verpakkingen à 120-225 gram"; 120 to 225 g.
  assert.equal(packSize("stegeman", false), null);
  assert.equal(packSize("stegeman"), null);
  // Lay's multipack: "Boxen á 12, 15 of 30 stuks"; 752.5, 370.5 and 330 g.
  assert.equal(packSize("lays", false), null);
  assert.equal(packSize("lays"), null);
});

test("pack size: a size inside a list of products is not the deal's", () => {
  // Shapes Jumbo uses for the whole deal.
  assert.deepEqual(jumboTileSize("Alle flessen à 750 ml, per fles<br />Land van herkomst: Spanje"), sz(0.75, "l"));
  assert.deepEqual(jumboTileSize("Ruby, Tawny of White<br />Fles 750 ml, per fles<br />Land van herkomst: Portugal"), sz(0.75, "l"));
  assert.deepEqual(jumboTileSize("Verpakking 10x 20 stuks"), sz(200, "stuk"));
  assert.deepEqual(jumboTileSize("24 x 33 cl"), sz(7.92, "l"));
  // One product's size among several products, live on 18 December 2026.
  assert.equal(packSize("laysOfDoritos"), null); // "Lay's chips 300 gram, Lay's Sensations, …"
  assert.equal(packSize("grolschSpeciaal"), null); // "Krat, set à 6 flesjes of blikjes of los blik à 50 cl"
  // A tray of 24 cans is not one 33 cl can (a season tile, 18 December 2026).
  assert.equal(jumboTileSize("Tray met 24 blikken à 33cl"), null);
});

test("pack size: no size stated", () => {
  // Granaatappel: "Los, per stuk", product without a size label.
  assert.equal(packSize("granaatappel", false), null);
  assert.equal(packSize("granaatappel"), null);
  assert.equal(jumboPackSize(null, []), null);
  assert.equal(jumboPackSize(null, null), null);
});

test("pack size: multipacks are the total", () => {
  // Red Bull: "Tray blikken á 24x250ml", products "24 x 250 ml".
  assert.deepEqual(packSize("redBull", false), sz(6, "l"));
  assert.deepEqual(packSize("redBull"), sz(6, "l"));
  // Leffe Blond Blik 4x6-pack: no subtitle; product "4 x 6 x 330 ml".
  assert.equal(packSize("leffe", false), null);
  assert.deepEqual(packSize("leffe"), sz(7.92, "l"));
});

test("pack size: the tile and the page disagree, so none", () => {
  // Jumbo aardappelen, 13 December 2026: "Zak 1,5 kilo", but the page listed a
  // 1,5 kg and a 1 kg bag (product subtitles written as Jumbo writes them).
  const aardappelen = [{ subtitle: "1.5 KG" }, { subtitle: "1 KG" }];
  assert.equal(jumboPackSize("Zak 1,5 kilo", aardappelen), null);
  // One product of another size among products without a label is enough.
  assert.equal(jumboPackSize("Zak 500 gram", [{ subtitle: null }, { subtitle: "1 KG" }]), null);
  // The real Spruiten tile against a page that said otherwise.
  assert.equal(jumboPackSize(sizeCase("spruiten").subtitle, [{ subtitle: "1 KG" }]), null);
  // withDetailSize drops the tile's size when the page disagrees.
  const offer = promotionToOffer({ ...base, subtitle: "Zak 1,5 kilo", tags: [{ text: "25% korting" }] }, today);
  assert.ok(offer);
  assert.equal(offer.contentAmount, 1.5);
  const sized = withDetailSize(offer, { ...base, subtitle: "Zak 1,5 kilo" }, aardappelen);
  assert.deepEqual([sized.contentAmount, sized.contentUnit], [null, null]);
});

test("pack size: the unit agrees with Jumbo's own price per unit", () => {
  for (const [name, c] of Object.entries(SIZE_CASES)) {
    if (name.startsWith("_")) continue;
    const size = jumboPackSize(c.subtitle, c.products);
    if (!size || size.contentUnit === "stuk") continue;
    for (const p of c.products) {
      if (p.pricePerUnit) assert.equal(p.pricePerUnit.unit, size.contentUnit, `${name}: ${p.title}`);
    }
  }
});

test("addDetailPrices: a size from a fetched promotion page reaches the offer; no page is fetched for a size", async () => {
  const cases = ["spruiten", "feeststol", "fanta", "granaatappel", "leffe"].map(sizeCase);
  const entries = cases.map((c) => {
    const promo = packTile(c);
    const offer = promotionToOffer(promo, today);
    assert.ok(offer, c.title);
    return { promo, offer };
  });
  const fetched: string[] = [];
  const run = await addDetailPrices(
    entries,
    async (url) => {
      const id = url.split("/").pop()!;
      fetched.push(id);
      const c = cases.find((x) => x.id === id)!;
      return nuxtPayload({ [`promotion-products:${id}`]: { products: c.products } });
    },
    { delayMs: 0 },
  );
  // "2 voor 3,99" (Fanta) has no promo price on its page: not fetched.
  assert.deepEqual(fetched, ["3025253", "3023474", "3025238", "3023356"]);
  const shown = run.offers.map((o) => [o.name, o.contentAmount, o.contentUnit]);
  assert.deepEqual(shown, [
    ["Spruiten", 0.5, "kg"],
    ["Jumbo luxe feeststol", 0.75, "kg"],
    ["Fanta, Sprite of Fernandes", 1.5, "l"],
    ["Granaatappel", null, null],
    ["Leffe Blond Blik 4x6-pack", 7.92, "l"],
  ]);
});
