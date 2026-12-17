// Unit tests for the FAQ on the store and category pages and the offer-text
// helpers it uses. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FAQ_FIRST_SENTENCE_MAX, landingDescription, landingFaq, landingMetaTitle, scopePagePath, type LandingScope } from "./landing-copy";
import { feedPageCount } from "./offers-query";
import { isLabelName, multiBuyNl, parseMultiBuy, productPhrase } from "./offer-text";
import { CATEGORY_PAGES, STORE_PAGES, storeByDbSlug, categoryByUrlSlug } from "./seo";
import type { LandingData } from "./queries/landing";

const ah = storeByDbSlug("ah")!;
const jumbo = storeByDbSlug("jumbo")!;
const groente = categoryByUrlSlug("groente")!;

function data(over: Partial<LandingData> = {}): LandingData {
  return {
    firstPage: { items: [], total: 0, page: 1, pageSize: 24 } as unknown as LandingData["firstPage"],
    offers: [],
    total: 292,
    upcomingTotal: 0,
    usualFrom: "2026-12-07",
    usualUntil: "2026-12-13",
    biggestDiscount: {
      name: "Alle De Vegetarische Slager*",
      store: "Albert Heijn",
      percent: 50,
      salePrice: null,
      originalPrice: null,
      until: "2026-12-13",
    },
    cheapest: { name: "AH Boerenkool 300 gram", store: "Albert Heijn", price: 2.49, offerText: "2 voor 2,49" },
    byStore: [
      { slug: "dirk", name: "Dirk", count: 17 },
      { slug: "ah", name: "Albert Heijn", count: 16 },
      { slug: "aldi", name: "Aldi", count: 12 },
    ],
    byCategory: [],
    updatedAt: "2026-12-09T13:20:00.000Z",
    ...over,
  };
}

const firstSentence = (a: string) => a.split(/(?<=[.;])\s/)[0];
// euroLabel puts a no-break space after €; compare with a plain one.
const answer = (faq: Array<{ q: string; a: string }>, start: string) =>
  faq.find((f) => f.q.startsWith(start))!.a.replace(/ /g, " ");

test("isLabelName spots promo labels posing as product names", () => {
  assert.equal(isLabelName("OP=OP SINT"), true);
  assert.equal(isLabelName("BONUS"), true);
  assert.equal(isLabelName("Kerstkaart op = op"), true);
  assert.equal(isLabelName("AH Boerenkool 300 gram"), false);
  assert.equal(isLabelName("IAMS kattenbrokjes"), false);
});

test("productPhrase drops stars and reads 'Alle <merk>' as a sentence", () => {
  assert.equal(productPhrase("Alle De Vegetarische Slager*"), "alle producten van De Vegetarische Slager");
  assert.equal(productPhrase("Alle Dreft"), "alle producten van Dreft");
  assert.equal(productPhrase("Alle HEMA kaarsen of geurkaarsen"), "alle HEMA kaarsen of geurkaarsen");
  assert.equal(productPhrase("Leffe Blond 0.0"), "Leffe Blond 0.0");
});

test("parseMultiBuy reads 'x voor y' labels and nothing else", () => {
  assert.equal(multiBuyNl(parseMultiBuy("2 VOOR 3.99")!), `2 voor ${"€ 3,99"}`);
  assert.deepEqual(parseMultiBuy("2 voor 69,-"), { count: 2, price: 69 });
  assert.deepEqual(parseMultiBuy("2 voor 2,49"), { count: 2, price: 2.49 });
  assert.equal(parseMultiBuy("VOOR 1.49"), null);
  assert.equal(parseMultiBuy("1+1 GRATIS"), null);
  assert.equal(parseMultiBuy("per stuk 0,89"), null);
  assert.equal(parseMultiBuy(null), null);
});

test("store FAQ: the biggest discount names the store, the percentage and the end date", () => {
  const { nl } = landingFaq({ store: ah }, data());
  assert.equal(
    answer(nl, "Wat is de grootste korting"),
    "De grootste korting bij Albert Heijn deze week is 50% op alle producten van De Vegetarische Slager, geldig t/m 13 december.",
  );
});

test("store FAQ: the cheapest deal names the multi-buy, not just the bundle price", () => {
  const { nl, en } = landingFaq({ store: ah }, data());
  assert.equal(
    answer(nl, "Wat is de goedkoopste"),
    "De goedkoopste aanbieding bij Albert Heijn deze week is AH Boerenkool 300 gram: 2 voor € 2,49.",
  );
  assert.equal(answer(en, "What is the cheapest"), "The cheapest deal at Albert Heijn this week is AH Boerenkool 300 gram: 2 for €2.49.");
});

test("next week: Albert Heijn names its publishing moment, other stores don't get one made up", () => {
  const ahNext = answer(landingFaq({ store: ah }, data()).nl, "Staan de");
  assert.equal(
    ahNext,
    "De Albert Heijn aanbiedingen van volgende week staan nog niet online; Albert Heijn publiceert de nieuwe folder meestal op vrijdagmiddag rond 13.00 uur.",
  );
  const jumboNext = answer(landingFaq({ store: jumbo }, data()).nl, "Staan de");
  assert.match(jumboNext, /^De Jumbo aanbiedingen van volgende week staan nog niet online\. Zodra Jumbo/);
  assert.doesNotMatch(jumboNext, /vrijdag/);
  const online = answer(landingFaq({ store: jumbo }, data({ upcomingTotal: 140 })).nl, "Staan de");
  assert.match(online, /^De Jumbo aanbiedingen van volgende week staan al online: 140 acties/);
});

test("category FAQ: stores, discount with prices and cheapest deal name the category", () => {
  const d = data({
    total: 86,
    biggestDiscount: { name: "Oranje pompoen Holland", store: "Dirk", percent: 50, salePrice: 0.99, originalPrice: 1.99, until: "2026-12-13" },
    cheapest: { name: "PLUS Courgette groen", store: "PLUS", price: 0.69, offerText: null },
  });
  const { nl } = landingFaq({ category: groente }, d);
  assert.equal(
    firstSentence(answer(nl, "Welke supermarkten")),
    "Aanbiedingen voor groente zijn er deze week bij 3 supermarkten: 86 acties, waarvan de meeste bij Dirk (17) en Albert Heijn (16).",
  );
  assert.equal(
    answer(nl, "Waar is de korting"),
    "De grootste korting op groente deze week is 50% op Oranje pompoen Holland bij Dirk, voor € 0,99 in plaats van € 1,99.",
  );
  assert.equal(
    answer(nl, "Wat is de goedkoopste"),
    "De goedkoopste aanbieding voor groente deze week is PLUS Courgette groen bij PLUS voor € 0,69.",
  );
});

test("store + category FAQ asks and answers about that category at that store", () => {
  const { nl } = landingFaq({ store: ah, category: groente }, data());
  assert.ok(nl.some((f) => f.q === "Wat is de grootste korting op groente bij Albert Heijn deze week?"));
  assert.match(answer(nl, "Wat is de grootste korting"), /^De grootste korting op groente bij Albert Heijn deze week is/);
  assert.match(answer(nl, "Wat is de goedkoopste"), /^De goedkoopste aanbieding voor groente bij Albert Heijn deze week is/);
});

test("every page: answers name their subject, have no stars, first sentence within the limit", () => {
  const long = "Extra lange productnaam met heel veel woorden om de lengte van de eerste zin te testen";
  const d = data({
    biggestDiscount: { name: `${long}*`, store: "Gall & Gall", percent: 87, salePrice: 1.99, originalPrice: 14.99, until: "2026-12-13" },
    cheapest: { name: long, store: "Gall & Gall", price: 0.49, offerText: "2 VOOR 3.99" },
    byStore: [
      { slug: "gall", name: "Gall & Gall", count: 200 },
      { slug: "dekamarkt", name: "DekaMarkt", count: 50 },
      { slug: "hoogvliet", name: "Hoogvliet", count: 20 },
    ],
  });
  const scopes: LandingScope[] = [
    ...STORE_PAGES.map((store) => ({ store })),
    ...CATEGORY_PAGES.map((category) => ({ category })),
    ...CATEGORY_PAGES.map((category) => ({ store: ah, category })),
  ];
  for (const scope of scopes) {
    for (const { q, a } of landingFaq(scope, d).nl) {
      assert.doesNotMatch(a, /\*/, q);
      assert.ok(firstSentence(a).length <= FAQ_FIRST_SENTENCE_MAX, `${firstSentence(a).length}: ${a}`);
      if (scope.store) assert.ok(a.includes(scope.store.name), `${q} → ${a}`);
      if (scope.category) assert.ok(a.includes(scope.category.noun), `${q} → ${a}`);
      assert.doesNotMatch(a, /^(Dit|Het|Deze|Ja|Nee|Nog niet)\b/, a);
    }
  }
});

test("later pages (?pagina=N) have their own path, title and description", () => {
  assert.equal(scopePagePath({ store: ah }, 1), "/albert-heijn");
  assert.equal(scopePagePath({ store: ah, category: groente }, 3), "/albert-heijn/groente?pagina=3");
  assert.equal(landingMetaTitle({ store: ah }, 2), "AH bonus deze week, pagina 2 | Check de bonus");
  assert.ok(landingMetaTitle({ category: groente }, 12).endsWith(", pagina 12 | Check de bonus"));
  assert.notEqual(landingMetaTitle({ store: ah }, 2), landingMetaTitle({ store: ah }));
  const d = landingDescription({ store: ah }, data({ total: 292 }), 13);
  assert.match(d, /^AH bonus deze week, pagina 13 van 13: aanbiedingen 289 t\/m 292 van de 292\./);
  assert.ok(d.length <= 160, d);
  assert.deepEqual([0, 1, 24, 25, 292].map(feedPageCount), [1, 1, 1, 2, 13]);
});
