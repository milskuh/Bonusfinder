// A store/category page with no offers this week must still render (GSC
// indexing task I1): every helper the page templates call is run here with an
// empty week, for every store, category and store × category page. And a store ×
// category page the store can't have (Gall & Gall × huisdier) doesn't exist.
// Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Category } from "@prisma/client";
import {
  landingCrumbs,
  landingDescription,
  landingFaq,
  landingLinks,
  landingMetaTitle,
  landingTitle,
  scopePath,
  type LandingScope,
} from "./landing-copy";
import { landingFigures, landingIntro, landingSource } from "./landing-intro";
import { nextWeekCopy } from "./next-week";
import { breadcrumbLd, faqLd, offerListLd } from "./structured-data";
import { feedPageCount, heroItems } from "./offers-query";
import { scopeForCombo, scopeForSlug } from "./landing-route";
import { CATEGORY_PAGES, STORE_PAGES, categoryByUrlSlug, filterPath, storeByUrlSlug, storeSells } from "./seo";
import type { LandingData, NextWeekData } from "./queries/landing";

const emptyPage = { items: [], total: 0, page: 1, pageSize: 24, pageCount: 1 } as LandingData["firstPage"];

const emptyWeek: LandingData = {
  firstPage: emptyPage,
  offers: [],
  total: 0,
  upcomingTotal: 0,
  usualFrom: null,
  usualUntil: null,
  biggestDiscount: null,
  cheapest: null,
  byStore: [],
  byCategory: [],
  updatedAt: null,
};

const noCounts = {
  byStore: new Map<string, number>(),
  byCategory: new Map<Category, number>(),
  byStoreCategory: new Map<string, number>(),
};

const scopes: LandingScope[] = [
  ...STORE_PAGES.map((store) => ({ store })),
  ...CATEGORY_PAGES.map((category) => ({ category })),
  ...STORE_PAGES.flatMap((store) =>
    CATEGORY_PAGES.filter((c) => storeSells(store, c.category)).map((category) => ({ store, category })),
  ),
];

test("every page template helper handles a week without offers", () => {
  assert.equal(feedPageCount(0), 1, "an empty page still has page 1");
  for (const scope of scopes) {
    const where = scopePath(scope);
    assert.ok(landingTitle(scope), where);
    assert.ok(landingMetaTitle(scope), where);
    assert.ok(landingDescription(scope, emptyWeek), where);
    assert.equal(landingIntro(scope, emptyWeek), null, `${where}: no intro without offers`);
    assert.deepEqual(landingFigures(scope, emptyWeek, noCounts, 50), { nl: [], en: [] }, where);
    const faq = landingFaq(scope, emptyWeek);
    assert.ok(Array.isArray(faq.nl) && Array.isArray(faq.en), where);
    for (const section of landingLinks(scope, noCounts)) assert.ok(Array.isArray(section.links), where);
    landingSource(scope);
    const crumbs = landingCrumbs(scope);
    assert.ok(JSON.stringify(breadcrumbLd(crumbs)), where);
    assert.ok(JSON.stringify(faqLd(faq.nl)), where);
    const list = offerListLd({
      name: landingTitle(scope),
      description: landingDescription(scope, emptyWeek),
      path: where,
      offers: [],
      dateModified: null,
    });
    assert.ok(JSON.stringify(list), where);
    assert.deepEqual(heroItems({}, !!scope.category), [], where);
  }
});

test("volgende-week copy handles a store without next week's offers", () => {
  const none: NextWeekData = { firstPage: emptyPage, total: 0, usualFrom: null, usualUntil: null, updatedAt: null };
  for (const store of STORE_PAGES) {
    const copy = nextWeekCopy(store, none, new Date("2026-12-10T12:00:00Z"));
    assert.equal(copy.online, false, store.name);
    assert.ok(copy.title && copy.description && copy.intro.nl.h1 && copy.intro.nl.answer, store.name);
  }
});

test("a store × category page exists only for a category the store sells", () => {
  const gall = storeByUrlSlug("gall-en-gall")!;
  const ah = storeByUrlSlug("albert-heijn")!;
  assert.equal(scopeForCombo("gall-en-gall", "huisdier"), null);
  assert.equal(scopeForCombo("gall-en-gall", "groente"), null);
  assert.ok(scopeForCombo("gall-en-gall", "alcohol"));
  assert.ok(scopeForCombo("albert-heijn", "huisdier"));
  assert.equal(scopeForCombo("albert-heijn", "bestaat-niet"), null);
  assert.ok(scopeForSlug("gall-en-gall"));
  // The feed doesn't move to a 404 URL for an impossible filter: it keeps query parameters.
  assert.equal(filterPath(["gall"], [categoryByUrlSlug("huisdier")!.category]), null);
  assert.equal(filterPath(["gall"], [categoryByUrlSlug("alcohol")!.category]), "/gall-en-gall/alcohol");
  // Hubs never link to an impossible combination, even when a misfiled offer gives it a count.
  const misfiled = { ...noCounts, byStoreCategory: new Map([["gall|HUISDIER", 4]]) };
  const hrefs = landingLinks({ store: gall }, misfiled).flatMap((s) => s.links.map((l) => l.href));
  assert.ok(!hrefs.includes("/gall-en-gall/huisdier"));
  assert.ok(storeSells(ah, categoryByUrlSlug("huisdier")!.category));
  const possible = STORE_PAGES.flatMap((s) => CATEGORY_PAGES.filter((c) => storeSells(s, c.category)));
  assert.equal(possible.length, 8 * CATEGORY_PAGES.length + 4);
});
