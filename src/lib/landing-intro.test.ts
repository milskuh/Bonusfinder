// Unit tests for the H1 and answer block on the store and category pages, and
// the week/date helpers they use. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { INTRO_FIRST_SENTENCE_MAX, landingFigures, landingIntro as landingIntroAt, landingSource, storesLabel, weekWords } from "./landing-intro";
import { CATEGORY_PAGES, STORE_PAGES, categoryByUrlSlug, dateTimeLabel, dayRangeLabel, isoWeek, isoWeekDays, storeByDbSlug, usualWindow } from "./seo";
import type { LandingScope } from "./landing-copy";
import type { LandingData } from "./queries/landing";

/** Wednesday 9 December 2026, week 50: the test data's folder (7–13 December) runs. */
const WED = new Date("2026-12-09T12:00:00Z");
const landingIntro = (
  scope: LandingScope,
  d: LandingData,
  site: Parameters<typeof landingIntroAt>[2] = null,
  counts: Parameters<typeof landingIntroAt>[3] = null,
) => landingIntroAt(scope, d, site, counts, WED);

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
      "Check de bonus haalt de aanbiedingen drie keer per dag op bij Albert Heijn.",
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

// 17 December 2026 the pages said "week 49 (30 november t/m 20 december)" on
// /alcohol and "week 51" on /baby-kind: the week number must be this week's.
test("the week is always this week's; older folders say since when", () => {
  const thu = new Date("2026-12-17T12:00:00Z"); // week 51
  const gall = storeByDbSlug("gall")!;
  const dirk = storeByDbSlug("dirk")!;
  const hoogvliet = storeByDbSlug("hoogvliet")!;
  const alcohol = categoryByUrlSlug("alcohol")!;
  const at = (scope: LandingScope, from: string, until: string) =>
    landingIntroAt(scope, data({ usualFrom: from, usualUntil: until }), null, null, thu)!;

  // Every store at once: this week's Monday to Sunday, whatever the folders.
  const cat = at({ category: alcohol }, "2026-11-30", "2026-12-20");
  assert.equal(cat.week, 51);
  assert.equal(cat.nl.h1, "Alcohol aanbiedingen in week 51 (14 t/m 20 december 2026)");
  assert.match(cat.nl.answer, /^In week 51 \(14 t\/m 20 december 2026\) zijn er/);
  assert.equal(at({ category: groente }, "2026-12-14", "2026-12-27").nl.h1, "Groente aanbiedingen in week 51 (14 t/m 20 december 2026)");

  // A store's own folder: its own dates, this week's number…
  assert.equal(at({ store: hoogvliet }, "2026-12-16", "2026-12-27").nl.h1, "Hoogvliet aanbiedingen week 51 (16 t/m 27 december 2026)");
  assert.equal(at({ store: dirk }, "2026-12-13", "2026-12-19").nl.h1, "Dirk aanbiedingen week 51 (13 t/m 19 december 2026)");
  // …and a folder of several weeks that began earlier says since which week.
  const long = at({ store: gall }, "2026-11-30", "2026-12-20");
  assert.equal(long.week, 51);
  assert.equal(long.nl.h1, "Gall & Gall aanbiedingen sinds week 49 (30 november t/m 20 december 2026)");
  assert.match(long.nl.answer, /^Gall & Gall heeft sinds week 49 \(30 november t\/m 20 december 2026\) 292 aanbiedingen\./);
  assert.equal(long.en.h1, "Gall & Gall deals since week 49 (30 November – 20 December 2026)");
  assert.equal(
    at({ store: gall, category: alcohol }, "2026-11-30", "2026-12-20").nl.h1,
    "Alcohol aanbiedingen bij Gall & Gall sinds week 49 (30 november t/m 20 december 2026)",
  );

  // A page without offers this week: this week's number and dates.
  const empty = landingIntroAt({ store: dirk }, data({ total: 0 }), { from: "2026-11-30", until: "2026-12-20" }, null, thu)!;
  assert.equal(empty.nl.h1, "Dirk aanbiedingen week 51 (14 t/m 20 december 2026)");
});

test("weekWords and isoWeekDays across the new year", () => {
  assert.deepEqual(isoWeekDays("2026-12-17"), { from: "2026-12-14", until: "2026-12-20" });
  assert.deepEqual(isoWeekDays("2027-01-01"), { from: "2026-12-28", until: "2027-01-03" });
  assert.equal(weekWords("2027-01-01").nl, "week 53 (28 december 2026 t/m 3 januari 2027)");
});

// Start and end counted as one pair: separate most-common start and end days
// gave windows no offer has ("2 t/m 27 december" on /jumbo/frisdrank).
test("usualWindow takes the most common start-and-end pair", () => {
  const w = (from: string, until: string) => ({ validFrom: new Date(`${from}T08:00:00Z`), validUntil: new Date(`${until}T20:00:00Z`) });
  const windows = [
    w("2026-12-02", "2026-12-20"),
    w("2026-12-02", "2026-12-27"),
    w("2026-12-02", "2026-12-27"),
    w("2026-12-14", "2026-12-20"),
    w("2026-12-14", "2026-12-20"),
    w("2026-12-14", "2026-12-20"),
  ];
  assert.deepEqual(usualWindow(windows), { from: "2026-12-14", until: "2026-12-20" });
  assert.equal(usualWindow([]), null);
  // AH's end, Sunday 23:59:59 Dutch time stored in UTC, is still Sunday.
  assert.deepEqual(
    usualWindow([{ validFrom: new Date("2026-12-13T23:00:00Z"), validUntil: new Date("2026-12-20T22:59:59Z") }]),
    { from: "2026-12-14", until: "2026-12-20" },
  );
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
  assert.equal(store.nl[1], "Met 292 aanbiedingen heeft Albert Heijn 39% van alle 752 aanbiedingen die deze week op check de bonus staan.");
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

// GSC indexing task I7: each store × category page compares itself with the
// other stores in its first paragraph; Gall & Gall is kept apart (CLAUDE.md).
test("store × category answer compares with other supermarkets", () => {
  const vlees = categoryByUrlSlug("vlees")!;
  const alcohol = categoryByUrlSlug("alcohol")!;
  const gall = storeByDbSlug("gall")!;
  const counts = (m: Record<string, number>) => ({
    byStore: new Map<string, number>(),
    byCategory: new Map(),
    byStoreCategory: new Map(Object.entries(m)),
  }) as Parameters<typeof landingFigures>[2];
  const intro = (store: typeof ah, cat: typeof vlees, total: number, c: Record<string, number>) =>
    landingIntro({ store, category: cat }, data({ total }), null, counts(c))!;

  const second = intro(ah, vlees, 10, { "ah|VLEES": 10, "aldi|VLEES": 22, "dirk|VLEES": 8 });
  assert.equal(firstSentence(second.nl.answer), "Albert Heijn heeft in week 50 (7 t/m 13 december 2026) 10 aanbiedingen voor vlees, na Aldi (22) de meeste.");
  assert.equal(firstSentence(second.en.answer), "Albert Heijn has 10 meat deals in week 50 (7–13 December 2026), the most after Aldi (22).");
  const top = intro(ah, vlees, 30, { "aldi|VLEES": 22, "dirk|VLEES": 8 });
  assert.match(firstSentence(top.nl.answer), /30 aanbiedingen voor vlees, de meeste van alle supermarkten, gevolgd door Aldi \(22\)\.$/);
  const tied = intro(ah, vlees, 22, { "aldi|VLEES": 22 });
  assert.match(firstSentence(tied.nl.answer), /, net als Aldi de meeste\.$/);
  const third = intro(ah, vlees, 5, { "aldi|VLEES": 22, "dirk|VLEES": 8 });
  assert.match(firstSentence(third.nl.answer), /5 aanbiedingen voor vlees; Aldi heeft er de meeste \(22\)\.$/);
  const alone = intro(ah, vlees, 5, {});
  assert.match(firstSentence(alone.nl.answer), /, als enige supermarkt\.$/);

  // Gall & Gall's 263 never rank among the supermarkets…
  const ahAlcohol = intro(ah, alcohol, 13, { "gall|ALCOHOL": 263, "hoogvliet|ALCOHOL": 34, "jumbo|ALCOHOL": 16 });
  assert.doesNotMatch(ahAlcohol.nl.answer, /Gall/);
  assert.match(ahAlcohol.nl.answer, /Hoogvliet heeft er de meeste \(34\)/);
  // …and Gall & Gall's own page names the supermarket with the most, apart.
  const gallAlcohol = intro(gall, alcohol, 263, { "gall|ALCOHOL": 263, "hoogvliet|ALCOHOL": 34 });
  assert.match(gallAlcohol.nl.answer, /^Gall & Gall heeft in week 50 .* 263 aanbiedingen voor bier, wijn en sterke drank/);
  assert.match(gallAlcohol.nl.answer, /[Bb]ij de supermarkten heeft Hoogvliet er de meeste \(34\)\./);

  // Every combination: first sentence ≤ 160, first paragraph names store, category, count and another store.
  const many: Record<string, number> = {};
  STORE_PAGES.forEach((s, i) => CATEGORY_PAGES.forEach((c) => (many[`${s.dbSlug}|${c.category}`] = 5 + i)));
  for (const s of STORE_PAGES)
    for (const c of CATEGORY_PAGES) {
      const own = many[`${s.dbSlug}|${c.category}`];
      const i = intro(s, c, own, many);
      for (const answer of [i.nl.answer, i.en.answer]) {
        assert.ok(firstSentence(answer).length <= INTRO_FIRST_SENTENCE_MAX, answer);
        assert.ok(!/^(Dit|Het|Deze)\b/.test(answer) && !/\*/.test(answer), answer);
        assert.ok(STORE_PAGES.some((o) => o !== s && answer.includes(o.name)), answer);
      }
      assert.ok(i.nl.answer.includes(s.name) && i.nl.answer.includes(c.noun) && i.nl.answer.includes(String(own)), i.nl.answer);
    }
});

test("store counts keep Gall & Gall apart from the supermarkets", () => {
  assert.equal(storesLabel(["ah", "dirk", "gall"], "nl"), "2 supermarkten en Gall & Gall");
  assert.equal(storesLabel(["ah"], "nl"), "1 supermarkt");
  assert.equal(storesLabel(["gall"], "en"), "Gall & Gall");
  assert.equal(storesLabel(["ah", "jumbo", "gall"], "en"), "2 supermarkets and Gall & Gall");
  const alcohol = categoryByUrlSlug("alcohol")!;
  const byStore = [
    { slug: "gall", name: "Gall & Gall", count: 263 },
    { slug: "hoogvliet", name: "Hoogvliet", count: 34 },
    { slug: "jumbo", name: "Jumbo", count: 16 },
  ];
  const cat = landingIntro({ category: alcohol }, data({ total: 313, byStore }))!;
  assert.match(cat.nl.answer, /bij 2 supermarkten en Gall & Gall\./);
  const counts = { byStore: new Map([["gall", 295]]), byCategory: new Map(), byStoreCategory: new Map() } as Parameters<typeof landingFigures>[2];
  const fig = landingFigures({ category: alcohol }, data({ total: 313, byStore }), counts, 50);
  assert.equal(fig.nl[0], "In week 50 zijn 313 aanbiedingen voor bier, wijn en sterke drank actief bij 2 supermarkten en Gall & Gall; Hoogvliet heeft er 34.");
  assert.ok(fig.nl.includes("Drankwinkel Gall & Gall heeft er 263."));
});
