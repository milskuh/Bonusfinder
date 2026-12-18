// Unit tests for the Hoogvliet scraper's pure helpers. Run with `npm test`.
// No network: the promotion periods are inline fixtures shaped like the real
// hoogvliet.nl /aanbiedingen `__NEXT_DATA__` (props.pageProps.promotionPeriods).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Category } from "@prisma/client";
import {
  extractPeriods,
  hoogvlietImages,
  hoogvlietSize,
  parseContent,
  parseHvDate,
  parsePeriods,
  priceNumbers,
  type HvPeriod,
} from "./hoogvliet";

const PERIOD: HvPeriod = {
  weekNr: "2026-45",
  validFrom: "2026-11-04 00:00:00",
  validTo: "2026-11-10 23:59:59",
  groups: [
    {
      slug: "gratis-bezorging",
      name: "Gratis bezorging",
      items: [
        {
          sku: "26992462",
          name: "Lu, LiGa, Belvita, Tuc, Milka, Cote d'Or of Philadelphia",
          discount_label: "Bij 12.50 gratis bezorging",
          price_range: { minimum_price: { regular_price: { value: 0.93 }, final_price: { value: 0.93 } } },
          promotion_meta_data: { actietype: "gsk" },
        },
      ],
    },
    {
      slug: "koffie-thee",
      name: "Koffie, thee",
      items: [
        {
          sku: "202645100",
          name: "Pure gold oploskoffie",
          display_name: "Pure gold oploskoffie",
          brand: { value: "Douwe Egberts" },
          thumbnail: { url: "https://static.hoogvliet.nl/ecom/promoties/2026-45/202645100.jpg" },
          discount_label: "per pot",
          discount_label_bottom: 6.99,
          meta_original_price: { value: "9.29" },
          meta_promotion_price: { value: "6.99" },
          promotion_meta_data: {
            valid_from: "2026-11-04 00:00:00.000",
            valid_to: "2026-11-10 23:59:00.000",
            promotie_beschrijving: "Potten van 200 gram",
            actietype: "ACTIE",
          },
          categories: [{ name: "Koffie, thee" }],
        },
      ],
    },
    {
      slug: "huishouden",
      name: "Huishouden",
      items: [
        {
          sku: "202645200",
          name: "Ariel, Lenor of Vanish",
          discount_label: "1 + 1 Gratis",
          meta_original_price: { value: "9.90 - 41.98" },
          meta_promotion_price: { value: "4.95 - 20.99" },
          promotion_meta_data: { promotie_beschrijving: "Alle soorten", actietype: "1 + 1 Gratis" },
          categories: [{ name: "Huishouden" }],
        },
      ],
    },
  ],
};

test("priceNumbers: strings, ranges and numbers", () => {
  assert.deepEqual(priceNumbers("4.50 - 5.69"), [4.5, 5.69]);
  assert.deepEqual(priceNumbers("1,99"), [1.99]);
  assert.deepEqual(priceNumbers(2.89), [2.89]);
  assert.deepEqual(priceNumbers(0), []);
  assert.deepEqual(priceNumbers(null), []);
});

test("parseContent: a crate or pack counts every bottle or can", () => {
  // Descriptions as Hoogvliet sent them on 12 December 2026.
  const size = (d: string) => {
    const c = parseContent(d);
    return c.contentAmount == null ? null : `${c.contentAmount} ${c.contentUnit}`;
  };
  assert.equal(size("Krat met 24 flesjes van 0,3 liter 25% korting"), "7.2 l");
  assert.equal(size("Pak met 4 blikken van 0,25 liter per pak"), "1 l");
  assert.equal(size("Pak met 4 flessen van 0,5 liter per pak"), "2 l");
  assert.equal(size("Pak met 12 blikken van 0.33 liter per stuk"), "3.96 l");
  // A choice of pack or bottle size: no size rather than the first one.
  assert.equal(size("Pak met 6 blikken of flesjes van 0,3 - 0,5 liter 25% korting"), null);
  assert.equal(size("2 pakken met 4 of 6 blikken of flesjes van 0,25 - 0,33 liter 1 + 1 Gratis"), null);
  // How many you buy, not what is in a pack: still one item.
  assert.equal(size("3 blikjes van 0.25 liter 3 voor"), "0.25 l");
  assert.equal(size("2 flessen van 0.75 liter 2 voor"), "0.75 l");
  // Unchanged: plain sizes and counts.
  assert.equal(size("Alle pakken met 4 stuks per pak"), "4 stuk");
  assert.equal(size("Pak van 1 liter per pak"), "1 l");
  assert.equal(size("Pakken van 300 gram of met 10 stuks per pak"), "0.3 kg");
  assert.equal(size("Zakken met 48 stuks per zak"), "48 stuk");
});

test("parseHvDate: naive values are local, Z/+00 values are UTC", () => {
  assert.equal(parseHvDate("2026-11-04 00:00:00.000")!.getTime(), new Date(2026, 10, 4).getTime());
  assert.equal(parseHvDate("2026-11-10T23:00:00.000000Z")!.toISOString(), "2026-11-10T23:00:00.000Z");
  assert.equal(parseHvDate("2026-11-04 00:00:00+00")!.toISOString(), "2026-11-04T00:00:00.000Z");
  assert.equal(parseHvDate(""), null);
});

test("parsePeriods: skips free delivery, prefixes brand, keeps multi-buy as offerText", () => {
  const offers = parsePeriods([PERIOD]);
  assert.equal(offers.length, 2);

  const [coffee, ariel] = offers;
  assert.equal(coffee.name, "Douwe Egberts Pure gold oploskoffie");
  assert.equal(coffee.salePrice, 6.99);
  assert.equal(coffee.originalPrice, 9.29);
  assert.equal(coffee.discountPercent, 25);
  assert.equal(coffee.contentAmount, 0.2);
  assert.equal(coffee.contentUnit, "kg");
  assert.equal(coffee.deepLink, "https://hoogvliet.nl/aanbiedingen/202645100");
  assert.equal(coffee.validFrom.getTime(), new Date(2026, 10, 4).getTime());
  assert.equal(coffee.validUntil.getTime(), new Date(2026, 10, 10, 23, 59).getTime());

  // 1+1 gratis: lowest per-unit promo price, no synthetic percentage.
  assert.equal(ariel.salePrice, 4.95);
  assert.equal(ariel.discountPercent, null);
  assert.equal(ariel.offerText, "1 + 1 Gratis");
  assert.equal(ariel.category, Category.HUISHOUDEN);
  // No item-level dates → falls back to the period window.
  assert.equal(ariel.validUntil.getTime(), new Date(2026, 10, 10, 23, 59, 59).getTime());
});

test("extractPeriods reads __NEXT_DATA__ and fails loudly without it", () => {
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { promotionPeriods: [PERIOD] } },
  })}</script></html>`;
  assert.equal(extractPeriods(html).length, 1);
  assert.throws(() => extractPeriods("<html></html>"), /__NEXT_DATA__/);
});

test("extractPeriods names the bot-protection page instead of blaming the layout", () => {
  const challenge = `<!doctype html><html lang="en"><head>
    <link href="/_fs-ch-1T1wmsGaOgGaSxcX/assets/styles.css" rel="stylesheet" />
    <title>Client Challenge</title></head><body><noscript>JavaScript is disabled</noscript></body></html>`;
  assert.throws(() => extractPeriods(challenge), /Client Challenge/);
});

test("hoogvlietImages: the promotion photo, then the covered products' own photos", () => {
  // Week 50 of 2026: the promotion photo of this Coca-Cola deal answered 404.
  const images = hoogvlietImages({
    thumbnail: { url: "https://static.hoogvliet.nl/ecom/promoties/2026-50/202650216.jpg" },
    child_skus: ["057418000", "724324000"],
    enabled_child_skus: ["724324000"],
  });
  assert.equal(images.imageUrl, "https://static.hoogvliet.nl/ecom/promoties/2026-50/202650216.jpg");
  assert.deepEqual(images.imageFallbacks, [
    "https://static.hoogvliet.nl/ecom/product/724324000.jpg", // enabled first
    "https://static.hoogvliet.nl/ecom/product/057418000.jpg",
  ]);
});

test("hoogvlietImages: no thumbnail or SKUs, and odd SKUs never become a path", () => {
  assert.deepEqual(hoogvlietImages({}), { imageUrl: null, imageFallbacks: [] });
  assert.deepEqual(hoogvlietImages({ child_skus: ["../x", ""] }).imageFallbacks, []);
});

// --- "Vast Laag": Hoogvliet's fixed low price is not a discount -------------

test("parsePeriods leaves out 'Vast Laag' items (deal price = regular price), keeps real deals (16 Dec 2026)", () => {
  const period: HvPeriod = {
    weekNr: "2026-51",
    validFrom: "2026-12-16 00:00:00.000",
    validTo: "2026-12-27 23:59:00.000",
    groups: [
      {
        name: "Vlees, vis, vega",
        items: [
          {
            sku: "202651001",
            display_name: "Luxe gourmetschotel",
            discount_label: "per stuk",
            discount_label_bottom: 12.99,
            meta_promotion_price: { value: "12.99" },
            price_range: { minimum_price: { regular_price: { value: 12.99 }, final_price: { value: 12.99 } } },
            promotion_meta_data: { promotie_beschrijving: "Per schotel", actietype: "Vast Laag", valid_to: "2026-12-27 23:59:00.000" },
          },
          {
            sku: "202651002",
            display_name: "Carpaccio",
            discount_label: "per pak",
            discount_label_bottom: 2.99,
            meta_original_price: { value: "3.79" },
            meta_promotion_price: { value: "2.99" },
            promotion_meta_data: { promotie_beschrijving: "Pak 123 gram", actietype: "ACTIE", valid_to: "2026-12-27 23:59:00.000" },
          },
        ],
      },
    ],
  };
  const offers = parsePeriods([period]);
  assert.deepEqual(offers.map((o) => o.name), ["Carpaccio"]);
  assert.equal(offers[0].originalPrice, 3.79);
  assert.equal(offers[0].discountPercent, 21);
});

// --- Pack size: description first, then the shelf product's attributes -------

const hvSizeFixture = JSON.parse(readFileSync(join(__dirname, "fixtures", "hoogvliet-size.json"), "utf8")) as {
  period: HvPeriod;
  items: NonNullable<NonNullable<HvPeriod["groups"]>[number]["items"]>;
};
const hvSizes = () =>
  new Map(
    parsePeriods([{ ...hvSizeFixture.period, groups: [{ name: "Aanbiedingen", items: hvSizeFixture.items }] }]).map((o) => [
      o.name,
      { contentAmount: o.contentAmount, contentUnit: o.contentUnit },
    ]),
  );

test("Hoogvliet size: sub_title_attributes fill in when description and label name none", () => {
  // "Per stuk" / "per bak", but the shelf product is 750 Gram.
  assert.deepEqual(hvSizes().get("Hoogvliet Luxe kipdijrollade"), { contentAmount: 0.75, contentUnit: "kg" });
});

test("Hoogvliet size: the description still wins over the attributes", () => {
  const sizes = hvSizes();
  // "Doos met 24 flesjes van 0.25 liter" is 6 l; the attributes say "24 Stuks".
  assert.deepEqual(sizes.get("Heineken"), { contentAmount: 6, contentUnit: "l" });
  // "Per schaal 2 stuks" as before, not the attributes' 340 Gram.
  assert.deepEqual(sizes.get("Hoogvliet Ambachtelijke cordon bleu"), { contentAmount: 2, contentUnit: "stuk" });
});

test("Hoogvliet size: one piece ('1 Stuk') is no size", () => {
  assert.deepEqual(hvSizes().get("Galia meloen"), { contentAmount: null, contentUnit: null });
  assert.deepEqual(hoogvlietSize({ sub_title_attributes: null }, "Alle soorten", "per pak"), {
    contentAmount: null,
    contentUnit: null,
  });
});
