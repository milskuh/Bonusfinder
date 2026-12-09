// Unit tests for the H1 and answer block on the store and category pages, and
// the week/date helpers they use. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { INTRO_FIRST_SENTENCE_MAX, landingFigures, landingIntro, landingSource } from "./landing-intro";
import { CATEGORY_PAGES, STORE_PAGES, categoryByUrlSlug, dateTimeLabel, dayRangeLabel, isoWeek, storeByDbSlug } from "./seo";
import type { LandingScope } from "./landing-copy";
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
    cheapest: null,
    byStore: [
      { slug: "dirk", name: "Dirk", count: 17 },
      { slug: "ah", name: "Albert Heijn", count: 16 },
    ],
    byCategory: [],
    updatedAt: null,
    ...over,
  };
}

const firstSentence = (s: string) => s.slice(0, s.search(/\.(\s|$)/) + 1);

test("isoWeek and dayRangeLabel", () => {
  assert.equal(isoWeek("2026-12-07"), 50);
  assert.equal(isoWeek("2026-12-13"), 50);
  assert.equal(isoWeek("2027-01-01"), 53);
  assert.equal(isoWeek("2026-01-01"), 1);
  assert.equal(dayRangeLabel("2026-12-07", "2026-12-13"), "7 t/m 13 december 2026");
  assert.equal(dayRangeLabel("2026-11-30", "2026-12-06"), "30 november t/m 6 december 2026");
  assert.equal(dayRangeLabel("2026-12-28", "2027-01-03"), "28 december 2026 t/m 3 januari 2027");
  assert.equal(dayRangeLabel("2026-12-07", "2026-12-13", "en"), "7–13 December 2026");
  assert.equal(dateTimeLabel("2026-12-09T13:20:00.000Z"), "9 december 2026, 14:20");
});

test("store page: H1 with week and dates, answer as in the brief", () => {
  const intro = landingIntro({ store: ah }, data())!;
  assert.equal(intro.week, 50);
  assert.equal(intro.nl.h1, "Albert Heijn bonus week 50 (7 t/m 13 december 2026)");
  assert.equal(
    intro.nl.answer,
    "Albert Heijn heeft in week 50 (7 t/m 13 december 2026) 292 bonusaanbiedingen. " +
      "De grootste korting is 50% op alle producten van De Vegetarische Slager. " +
      "Bonusfinder haalt de aanbiedingen drie keer per dag op bij Albert Heijn.",
  );
  assert.equal(landingIntro({ store: jumbo }, data())!.nl.h1, "Jumbo aanbiedingen week 50 (7 t/m 13 december 2026)");
});

test("category and combination pages name the category", () => {
  const cat = landingIntro({ category: groente }, data({ total: 86 }))!;
  assert.equal(cat.nl.h1, "Groente aanbiedingen in week 50 (7 t/m 13 december 2026)");
  assert.match(cat.nl.answer, /^In week 50 \(7 t\/m 13 december 2026\) zijn er 86 aanbiedingen voor groente bij 2 supermarkten\./);
  assert.match(cat.nl.answer, /, bij Albert Heijn\./);
  const combo = landingIntro({ store: ah, category: groente }, data({ total: 16 }))!;
  assert.equal(combo.nl.h1, "Groente aanbiedingen bij Albert Heijn in week 50 (7 t/m 13 december 2026)");
  assert.match(combo.nl.answer, /^Albert Heijn heeft in week 50 .* 16 aanbiedingen voor groente\./);
});

test("no offers: no intro, the feed keeps its own heading", () => {
  assert.equal(landingIntro({ store: ah }, data({ total: 0 })), null);
  assert.equal(landingIntro({ store: ah }, data({ usualFrom: null })), null);
});

test("every page: first sentence within the limit, names the subject, no raw data", () => {
  const scopes: LandingScope[] = [
    ...STORE_PAGES.map((store) => ({ store })),
    ...CATEGORY_PAGES.map((category) => ({ category })),
    ...STORE_PAGES.flatMap((store) => CATEGORY_PAGES.map((category) => ({ store, category }))),
  ];
  for (const scope of scopes) {
    const intro = landingIntro(scope, data({ total: 1234 }))!;
    for (const locale of ["nl", "en"] as const) {
      const { h1, answer } = intro[locale];
      const first = firstSentence(answer);
      assert.ok(first.length <= INTRO_FIRST_SENTENCE_MAX, `${first.length}: ${first}`);
      if (scope.store) assert.ok(first.includes(scope.store.name), first);
      if (scope.category && locale === "nl") assert.ok(first.includes(scope.category.noun), first);
      assert.ok(!/\*/.test(answer), answer);
      assert.ok(!/^(Dit|Het|Deze)\b/.test(answer), answer);
      assert.ok(h1.includes("week 50"), h1);
      assert.ok(answer.includes("1.234") || answer.includes("1,234"), answer);
    }
  }
});

test("figures: numbers per page, the subject named, no vague openers", () => {
  const counts = {
    byStore: new Map([["ah", 292], ["dirk", 300], ["jumbo", 160]]),
    byCategory: new Map([[groente.category, 70]]),
    byStoreCategory: new Map([["ah|GROENTE", 14], ["dirk|GROENTE", 17], ["plus|GROENTE", 12]]),
  } as Parameters<typeof landingFigures>[2];
  const store = landingFigures({ store: ah }, data({ byCategory: [{ category: groente.category, count: 14 }] }), counts, 50);
  assert.equal(store.nl[0], "De meeste Albert Heijn aanbiedingen in week 50 zijn in de categorieën groente (14).");
  assert.equal(store.nl[1], "Met 292 aanbiedingen heeft Albert Heijn 39% van alle 752 aanbiedingen die deze week op Bonusfinder staan.");
  const cat = landingFigures({ category: groente }, data({ total: 70 }), counts, 50);
  assert.equal(cat.nl[0], "In week 50 zijn 70 aanbiedingen voor groente actief bij 2 supermarkten; Dirk heeft er 17.");
  const combo = landingFigures({ store: ah, category: groente }, data({ total: 14 }), counts, 50);
  assert.equal(combo.nl[1], "Daarmee staat Albert Heijn op plaats 2 van de 3 supermarkten met aanbiedingen voor groente.");
  for (const f of [store, cat, combo]) {
    for (const line of [...f.nl, ...f.en]) assert.ok(!/^(Dit|Het|Deze)\b/.test(line), line);
  }
  assert.deepEqual(landingFigures({ store: ah }, data({ total: 0 }), counts, 50), { nl: [], en: [] });
  assert.deepEqual(landingSource({ store: ah }), { href: "https://www.ah.nl/bonus", label: "ah.nl/bonus" });
  assert.equal(landingSource({ category: groente }), null);
});
