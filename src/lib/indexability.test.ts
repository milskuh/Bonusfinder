// getIndexability (GSC indexing task I2): one rule for the robots tag, the
// sitemap and the links. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getIndexability, robotsFor } from "./indexability";
import { INDEXABLE_COMBOS, INDEXABLE_COMBOS_MIN } from "./indexable-combos";
import { CATEGORY_PAGES, STORE_PAGES, categoryByUrlSlug, filterPath, storeByUrlSlug, storeSells } from "./seo";
import { landingLinks, scopePath } from "./landing-copy";
import { INTRO_FIRST_SENTENCE_MAX, landingIntro } from "./landing-intro";
import type { LandingData } from "./queries/landing";

const store = (s: string) => storeByUrlSlug(s)!;
const category = (c: string) => categoryByUrlSlug(c)!;

test("fixed pages and next week are always indexable", () => {
  for (const kind of ["home", "hub", "privacy"] as const) assert.equal(getIndexability({ kind }), "index");
  assert.equal(getIndexability({ kind: "nextWeek" }), "index");
  for (const s of STORE_PAGES) assert.equal(getIndexability({ kind: "nextWeek", store: s }), "index", s.urlSlug);
});

// SEO-01: a store or category page without current offers is noindex, follow
// (and so out of the sitemap); a single offer makes it indexable.
test("store and category pages: noindex at 0 offers, indexable from 1", () => {
  for (const s of STORE_PAGES) {
    assert.equal(getIndexability({ kind: "landing", store: s, offers: 0 }), "noindex", s.urlSlug);
    assert.equal(getIndexability({ kind: "landing", store: s, offers: 1 }), "index", s.urlSlug);
  }
  for (const c of CATEGORY_PAGES) {
    assert.equal(getIndexability({ kind: "landing", category: c, offers: 0 }), "noindex", c.urlSlug);
    assert.equal(getIndexability({ kind: "landing", category: c, offers: 1 }), "index", c.urlSlug);
  }
  assert.deepEqual(robotsFor({ kind: "landing", category: category("eieren"), offers: 0 }), { index: false, follow: true });
  assert.equal(robotsFor({ kind: "landing", category: category("eieren"), offers: 1 }), undefined);
});

test("store × category without offers: noindex, even on the allowlist; impossible stays notFound", () => {
  for (const s of STORE_PAGES)
    for (const c of CATEGORY_PAGES)
      assert.equal(
        getIndexability({ kind: "landing", store: s, category: c, offers: 0 }),
        storeSells(s, c.category) ? "noindex" : "notFound",
        `${s.urlSlug}/${c.urlSlug}`,
      );
  // /jumbo/vis is allowlisted: one offer makes it indexable, none makes it noindex.
  const jumboVis = { kind: "landing", store: store("jumbo"), category: category("vis") } as const;
  assert.ok(INDEXABLE_COMBOS.has("jumbo/vis"));
  assert.equal(robotsFor({ ...jumboVis, offers: 1 }), undefined);
  assert.deepEqual(robotsFor({ ...jumboVis, offers: 0 }), { index: false, follow: true });
});

test("store × category with offers: allowlisted index, other possible noindex, impossible notFound", () => {
  let index = 0;
  let noindex = 0;
  let notFound = 0;
  for (const s of STORE_PAGES)
    for (const c of CATEGORY_PAGES) {
      const result = getIndexability({ kind: "landing", store: s, category: c, offers: 1 });
      const key = `${s.urlSlug}/${c.urlSlug}`;
      if (!storeSells(s, c.category)) assert.equal(result, "notFound", key);
      else assert.equal(result, INDEXABLE_COMBOS.has(key) ? "index" : "noindex", key);
      if (result === "index") index++;
      else if (result === "noindex") noindex++;
      else notFound++;
    }
  assert.equal(index, INDEXABLE_COMBOS.size);
  assert.equal(index + noindex + notFound, STORE_PAGES.length * CATEGORY_PAGES.length);
  assert.equal(getIndexability({ kind: "landing", store: store("gall-en-gall"), category: category("huisdier"), offers: 9 }), "notFound");
  assert.deepEqual(robotsFor({ kind: "landing", store: store("albert-heijn"), category: category("eieren"), offers: 9 }), {
    index: false,
    follow: true,
  });
});

test("later pages follow page 1", () => {
  const s = store("albert-heijn");
  for (const c of CATEGORY_PAGES)
    assert.equal(
      getIndexability({ kind: "landing", store: s, category: c, page: 3, offers: 60 }),
      getIndexability({ kind: "landing", store: s, category: c, offers: 60 }),
    );
  assert.equal(getIndexability({ kind: "landing", store: s, page: 2, offers: 60 }), "index");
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

test("a page without offers says so, dated by this week", () => {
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
    const intro = landingIntro(scope, empty, window, null, new Date("2026-12-09T12:00:00Z"))!;
    assert.equal(intro.week, 50);
    for (const t of [intro.nl, intro.en]) {
      assert.match(t.h1, /week 50/);
      const first = t.answer.split(/(?<=\.) /)[0];
      assert.ok(first.length <= INTRO_FIRST_SENTENCE_MAX, first);
      assert.doesNotMatch(first, /^(Dit|Het|Deze) /);
      assert.doesNotMatch(t.answer, /\*|undefined|NaN/);
    }
  }
  assert.match(landingIntro({ category: category("eieren") }, empty, window, null, new Date("2026-12-09T12:00:00Z"))!.nl.answer, /geen enkele supermarkt aanbiedingen voor eieren/);
  assert.match(landingIntro({ store: store("albert-heijn") }, empty, window, null, new Date("2026-12-09T12:00:00Z"))!.nl.answer, /^Albert Heijn heeft in week 50/);
});

// GSC indexing task I6: the link sections only point at indexable combinations;
// the feed's filters still reach every possible one.
test("hub links go only to indexable combinations; the filter reaches the rest", () => {
  const full = {
    byStore: new Map(STORE_PAGES.map((s) => [s.dbSlug, 100])),
    byCategory: new Map(CATEGORY_PAGES.map((c) => [c.category, 100])),
    byStoreCategory: new Map(STORE_PAGES.flatMap((s) => CATEGORY_PAGES.map((c) => [`${s.dbSlug}|${c.category}`, 10] as const))),
  };
  const scopes = [
    ...STORE_PAGES.map((s) => ({ store: s })),
    ...CATEGORY_PAGES.map((c) => ({ category: c })),
    ...STORE_PAGES.flatMap((s) => CATEGORY_PAGES.filter((c) => storeSells(s, c.category)).map((c) => ({ store: s, category: c }))),
  ];
  let combosLinked = 0;
  for (const scope of scopes)
    for (const section of landingLinks(scope, full))
      for (const { href } of section.links) {
        const parts = href.split("/").filter(Boolean);
        if (parts.length !== 2) continue;
        combosLinked++;
        assert.ok(INDEXABLE_COMBOS.has(parts.join("/")), `${scopePath(scope)} links to ${href}`);
      }
  assert.ok(combosLinked > 0);
  // /albert-heijn/vis is possible but not on the allowlist: no link, but the filter goes there.
  assert.ok(!INDEXABLE_COMBOS.has("albert-heijn/vis"));
  const ahLinks = landingLinks({ store: store("albert-heijn") }, full).flatMap((s) => s.links.map((l) => l.href));
  assert.ok(!ahLinks.includes("/albert-heijn/vis"));
  assert.equal(filterPath(["ah"], [category("vis").category]), "/albert-heijn/vis");
});

// SEO-01: an allowlisted combination without offers this week is noindex, so
// the hub links skip it that week, like the sitemap does.
test("hub links skip an allowlisted combination without offers", () => {
  const jumbo = store("jumbo");
  const counts = {
    byStore: new Map([[jumbo.dbSlug, 100]]),
    byCategory: new Map(CATEGORY_PAGES.map((c) => [c.category, 10])),
    byStoreCategory: new Map(CATEGORY_PAGES.map((c) => [`${jumbo.dbSlug}|${c.category}`, c.urlSlug === "vis" ? 0 : 10] as const)),
  };
  const hrefs = landingLinks({ store: jumbo }, counts).flatMap((s) => s.links.map((l) => l.href));
  assert.ok(INDEXABLE_COMBOS.has("jumbo/vis") && INDEXABLE_COMBOS.has("jumbo/kaas"));
  assert.ok(!hrefs.includes("/jumbo/vis"));
  assert.ok(hrefs.includes("/jumbo/kaas"));
});

test("the Bespaargids and an author page are indexable once they have a post; drafts never are", () => {
  assert.equal(getIndexability({ kind: "guides", empty: false }), "index");
  assert.deepEqual(robotsFor({ kind: "guides", empty: true }), { index: false, follow: true });
  assert.equal(getIndexability({ kind: "guide", draft: false }), "index");
  assert.deepEqual(robotsFor({ kind: "guide", draft: true }), { index: false, follow: true });
  assert.equal(getIndexability({ kind: "author", posts: 1 }), "index");
  assert.deepEqual(robotsFor({ kind: "author", posts: 0 }), { index: false, follow: true });
});
