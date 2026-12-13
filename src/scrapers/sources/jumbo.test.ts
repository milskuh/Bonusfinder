// Unit tests for the Jumbo scraper's pure helpers. Run with `npm test`.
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
  type JumboPromotion,
} from "./jumbo";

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
// Jumbo offers on bonusfinder.nu had a discountPercent.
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
 * A page holding `promotions` the way jumbo.com sends them: Nuxt's devalue form
 * (every object field and array element an index into one flat array), under
 * the same path as on the live page (data.nuTab.activeTab.runtimes[0]
 * .sections[0].promotions) and behind the same ["ShallowReactive", 1] head.
 */
function nuxtPage(promotions: JumboPromotion[]): string {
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
  put({ data: { nuTab: { activeTab: { runtimes: [{ sections: [{ promotions }] }] } } } });
  return `<html><script type="application/json" data-nuxt-data="nuxt-app" data-ssr="true" id="__NUXT_DATA__">${JSON.stringify(flat)}</script></html>`;
}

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
