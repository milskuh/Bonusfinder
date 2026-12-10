// getIndexability (GSC indexing task I2): one rule for the robots tag, the
// sitemap and the links. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getIndexability, robotsFor } from "./indexability";
import { INDEXABLE_COMBOS, INDEXABLE_COMBOS_MIN } from "./indexable-combos";
import { CATEGORY_PAGES, STORE_PAGES, categoryByUrlSlug, storeByUrlSlug, storeSells } from "./seo";
import { INTRO_FIRST_SENTENCE_MAX, landingIntro } from "./landing-intro";
import type { LandingData } from "./queries/landing";

const store = (s: string) => storeByUrlSlug(s)!;
const category = (c: string) => categoryByUrlSlug(c)!;

test("fixed pages, stores, categories and next week are always indexable", () => {
  for (const kind of ["home", "hub", "privacy"] as const) assert.equal(getIndexability({ kind }), "index");
  for (const s of STORE_PAGES) {
    assert.equal(getIndexability({ kind: "landing", store: s }), "index", s.urlSlug);
    assert.equal(getIndexability({ kind: "nextWeek", store: s }), "index", s.urlSlug);
  }
  // Also /eieren, whatever this week's count is: the rule doesn't read offers.
  for (const c of CATEGORY_PAGES) assert.equal(getIndexability({ kind: "landing", category: c }), "index", c.urlSlug);
  assert.equal(robotsFor({ kind: "landing", category: category("eieren") }), undefined);
});

test("store × category: allowlisted index, other possible noindex, impossible notFound", () => {
  let index = 0;
  let noindex = 0;
  let notFound = 0;
  for (const s of STORE_PAGES)
    for (const c of CATEGORY_PAGES) {
      const result = getIndexability({ kind: "landing", store: s, category: c });
      const key = `${s.urlSlug}/${c.urlSlug}`;
      if (!storeSells(s, c.category)) assert.equal(result, "notFound", key);
      else assert.equal(result, INDEXABLE_COMBOS.has(key) ? "index" : "noindex", key);
      if (result === "index") index++;
      else if (result === "noindex") noindex++;
      else notFound++;
    }
  assert.equal(index, INDEXABLE_COMBOS.size);
  assert.equal(index + noindex + notFound, STORE_PAGES.length * CATEGORY_PAGES.length);
  assert.equal(getIndexability({ kind: "landing", store: store("gall-en-gall"), category: category("huisdier") }), "notFound");
  assert.deepEqual(robotsFor({ kind: "landing", store: store("albert-heijn"), category: category("eieren") }), {
    index: false,
    follow: true,
  });
});

test("later pages follow page 1", () => {
  const s = store("albert-heijn");
  for (const c of CATEGORY_PAGES)
    assert.equal(
      getIndexability({ kind: "landing", store: s, category: c, page: 3 }),
      getIndexability({ kind: "landing", store: s, category: c }),
    );
  assert.equal(getIndexability({ kind: "landing", store: s, page: 2 }), "index");
});

test("account pages are noindex, follow", () => {
  assert.equal(getIndexability({ kind: "account" }), "noindex");
  assert.deepEqual(robotsFor({ kind: "account" }), { index: false, follow: true });
});

test("the allowlist only names combinations that exist", () => {
  assert.ok(INDEXABLE_COMBOS_MIN >= 1);
  assert.ok(INDEXABLE_COMBOS.size > 0);
  for (const key of INDEXABLE_COMBOS) {
    const [s, c] = key.split("/");
    assert.ok(storeByUrlSlug(s), key);
    assert.ok(categoryByUrlSlug(c), key);
    assert.ok(storeSells(storeByUrlSlug(s)!, categoryByUrlSlug(c)!.category), key);
  }
});

test("a page without offers says so, dated by the site-wide week", () => {
  const empty = {
    firstPage: { items: [], total: 0, page: 1, pageSize: 24, pageCount: 1 },
    offers: [],
    total: 0,
    usualFrom: null,
    usualUntil: null,
    biggestDiscount: null,
    byStore: [],
    byCategory: [],
    updatedAt: null,
  } as unknown as LandingData;
  const window = { from: "2026-12-07", until: "2026-12-13" };
  assert.equal(landingIntro({ category: category("eieren") }, empty), null, "no window: nothing to date it by");
  const scopes = [
    { category: category("eieren") },
    { store: store("albert-heijn") },
    { store: store("jumbo") },
    { store: store("albert-heijn"), category: category("eieren") },
  ];
  for (const scope of scopes) {
    const intro = landingIntro(scope, empty, window)!;
    assert.equal(intro.week, 50);
    for (const t of [intro.nl, intro.en]) {
      assert.match(t.h1, /week 50/);
      const first = t.answer.split(/(?<=\.) /)[0];
      assert.ok(first.length <= INTRO_FIRST_SENTENCE_MAX, first);
      assert.doesNotMatch(first, /^(Dit|Het|Deze) /);
      assert.doesNotMatch(t.answer, /\*|undefined|NaN/);
    }
  }
  assert.match(landingIntro({ category: category("eieren") }, empty, window)!.nl.answer, /geen enkele supermarkt aanbiedingen voor eieren/);
  assert.match(landingIntro({ store: store("albert-heijn") }, empty, window)!.nl.answer, /^Albert Heijn heeft in week 50/);
});
