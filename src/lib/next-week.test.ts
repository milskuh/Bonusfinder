import { test } from "node:test";
import assert from "node:assert/strict";
import { allStoresNextWeekCopy, folderWeek, nextFolderWindow, nextWeekCopy } from "./next-week";
import { nextWeekFaq } from "./landing-copy";
import { filterPath, storeByDbSlug } from "./seo";
import type { NextWeekData, StoreUpcoming } from "./queries/landing";

const ah = storeByDbSlug("ah")!;
const lidl = storeByDbSlug("lidl")!;
const wednesday = new Date("2026-12-09T12:00:00Z"); // week 50
const data = (over: Partial<NextWeekData> = {}): NextWeekData => ({
  firstPage: { items: [], total: over.total ?? 0, page: 1, pageSize: 24, pageCount: 1 },
  total: 0,
  usualFrom: null,
  usualUntil: null,
  updatedAt: null,
  ...over,
});

test("next week online: week, dates and count in title, H1 and answer", () => {
  const c = nextWeekCopy(ah, data({ total: 120, usualFrom: "2026-12-14", usualUntil: "2026-12-20" }), wednesday);
  assert.equal(c.online, true);
  assert.equal(c.title, "AH bonus volgende week (14 t/m 20 december) | Check de bonus");
  assert.equal(c.intro.nl.h1, "Albert Heijn bonus volgende week: week 51, 14 t/m 20 december 2026");
  assert.equal(c.intro.en.h1, "Albert Heijn deals next week: week 51, 14–20 December 2026");
  assert.match(c.intro.nl.answer, /^Albert Heijn heeft voor volgende week \(week 51, 14 t\/m 20 december 2026\) al 120 bonusaanbiedingen online\./);
  assert.ok(c.description.length <= 160);
});

test("not online yet: says when the folder is expected, no dates", () => {
  const c = nextWeekCopy(ah, data(), wednesday);
  assert.equal(c.online, false);
  assert.equal(c.title, "AH bonus volgende week | Check de bonus");
  assert.equal(c.intro.nl.h1, "Albert Heijn bonus volgende week");
  assert.match(c.intro.nl.answer, /vrijdagmiddag rond 13\.00 uur\.$/);
  assert.ok(c.intro.nl.answer.split(". ")[0].length <= 160);
});

test("offers starting later this week are not called next week's", () => {
  const c = nextWeekCopy(lidl, data({ total: 17, usualFrom: "2026-12-10", usualUntil: "2026-12-13" }), wednesday);
  assert.equal(c.online, false);
  assert.equal(c.intro.nl.h1, "Lidl aanbiedingen volgende week");
  assert.match(c.intro.nl.answer, /17 aanbiedingen klaar die later deze week beginnen \(10 t\/m 13 december 2026\)\.$/);
  for (const t of [c.intro.nl.answer, c.intro.en.answer]) assert.ok(!/^(Dit|Het|Deze)\b/.test(t));
});

// GSC indexing task I5: before next week's folder is out, the page still gives
// next week's dates (from the current folder) and names a day only with a source.
test("not online yet, with a current folder: next week's dates", () => {
  assert.deepEqual(nextFolderWindow({ from: "2026-12-07", until: "2026-12-13" }), { from: "2026-12-14", until: "2026-12-20" });
  assert.deepEqual(nextFolderWindow({ from: "2026-12-09", until: "2026-12-15" }), { from: "2026-12-16", until: "2026-12-22" });
  assert.equal(nextFolderWindow(null), null);
  // A three-week folder gives no dates for the next one.
  assert.equal(nextFolderWindow({ from: "2026-11-23", until: "2026-12-13" }), null);
  const gall = nextWeekCopy(storeByDbSlug("gall")!, data(), wednesday, { from: "2026-11-23", until: "2026-12-13" });
  assert.equal(gall.intro.nl.h1, "Gall & Gall aanbiedingen volgende week");
  const c = nextWeekCopy(ah, data(), wednesday, { from: "2026-12-07", until: "2026-12-13" });
  assert.equal(c.online, false);
  assert.equal(c.intro.week, 51);
  assert.equal(c.intro.nl.h1, "Albert Heijn bonus volgende week: week 51, 14 t/m 20 december 2026");
  assert.match(c.intro.nl.answer, /^De Albert Heijn aanbiedingen van volgende week \(week 51, 14 t\/m 20 december 2026\) staan nog niet online\. Albert Heijn publiceert de nieuwe folder meestal op vrijdagmiddag rond 13\.00 uur\.$/);
  for (const t of [c.intro.nl.answer, c.intro.en.answer]) assert.ok(t.split(/(?<=\.) /)[0].length <= 160, t);
});

// 17 December 2026 (week 51): /dirk/volgende-week said "volgende week: week 51".
// Dirk's next folder starts on Sunday 20 December but is mostly week 52.
test("a folder is named after the week that holds most of its days", () => {
  assert.equal(folderWeek({ from: "2026-12-20", until: "2026-12-26" }), 52);
  assert.equal(folderWeek({ from: "2026-12-10", until: "2026-12-13" }), 50);
  const thu = new Date("2026-12-17T12:00:00Z");
  const dirk = nextWeekCopy(storeByDbSlug("dirk")!, data(), thu, { from: "2026-12-13", until: "2026-12-19" });
  assert.equal(dirk.intro.week, 52);
  assert.equal(dirk.intro.nl.h1, "Dirk aanbiedingen volgende week: week 52, 20 t/m 26 december 2026");
  const online = nextWeekCopy(storeByDbSlug("dirk")!, data({ total: 40, usualFrom: "2026-12-20", usualUntil: "2026-12-26" }), thu);
  assert.equal(online.online, true);
  assert.equal(online.intro.nl.h1, "Dirk aanbiedingen volgende week: week 52, 20 t/m 26 december 2026");
});

test("no publication day or time for a store without a source", () => {
  const days = /maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|uur\b|\bpm\b|\bam\b/;
  for (const slug of ["jumbo", "lidl", "aldi", "plus", "dekamarkt", "gall"]) {
    const store = storeByDbSlug(slug)!;
    assert.equal(store.nextWeekOnline, undefined, slug);
    const c = nextWeekCopy(store, data(), wednesday, { from: "2026-12-09", until: "2026-12-15" });
    for (const t of [c.intro.nl.answer, c.intro.en.answer, c.description]) assert.doesNotMatch(t, days, `${slug}: ${t}`);
    const q = nextWeekFaq(store, 0, true);
    for (const t of [q.nl.a, q.en.a]) assert.doesNotMatch(t, days, `${slug}: ${t}`);
    assert.match(q.nl.a, /staan ze op deze pagina\.$/);
  }
  assert.match(nextWeekFaq(ah, 0, true).nl.a, /vrijdagmiddag rond 13\.00 uur\.$/);
  // The two other stores that name a moment on their own site (seo.ts).
  const dirk = nextWeekCopy(storeByDbSlug("dirk")!, data(), wednesday, { from: "2026-12-09", until: "2026-12-15" });
  assert.match(dirk.intro.nl.answer, /Dirk publiceert de nieuwe folder meestal op vrijdag om 18\.00 uur\.$/);
  assert.match(dirk.intro.en.answer, /on Friday at 6 pm\.$/);
  assert.match(nextWeekFaq(storeByDbSlug("hoogvliet")!, 0, true).nl.a, /Hoogvliet publiceert de nieuwe folder meestal op zaterdag\.$/);
  assert.match(nextWeekFaq(ah, 0, false).nl.q, /^Staan de Albert Heijn aanbiedingen van volgende week al online\?$/);
  assert.match(nextWeekFaq(ah, 120, true).nl.a, /120 acties, hierboven op deze pagina\.$/);
});

// /volgende-week: every supermarket at once.

const up = (slug: string, total: number, usualFrom: string, usualUntil: string): StoreUpcoming => ({
  slug,
  total,
  usualFrom,
  usualUntil,
});

test("/volgende-week before any folder is out: every supermarket waiting, known moments named", () => {
  const c = allStoresNextWeekCopy([], wednesday);
  assert.equal(c.online, false);
  assert.equal(c.title, "Supermarkt aanbiedingen volgende week | Check de bonus");
  assert.equal(c.intro.nl.h1, "Supermarkt aanbiedingen volgende week (week 51)");
  assert.equal(
    c.intro.nl.answer,
    "De aanbiedingen van volgende week (week 51) staan nog bij geen enkele supermarkt online. " +
      "Albert Heijn publiceert de nieuwe folder meestal op vrijdagmiddag rond 13.00 uur, Dirk op vrijdag om 18.00 uur en Hoogvliet op zaterdag. " +
      "Zodra een folder uit is, staan de aanbiedingen op deze pagina.",
  );
  assert.match(c.intro.en.answer, /^No supermarket has its deals for next week \(week 51\) online yet\. Albert Heijn usually publishes/);
  // Eight supermarkets; Gall & Gall is a drinks shop and stays out.
  assert.deepEqual(
    c.stores.map((s) => s.store.name),
    ["Albert Heijn", "Jumbo", "Lidl", "Aldi", "Dirk", "PLUS", "Hoogvliet", "DekaMarkt"],
  );
  assert.equal(c.stores[0].nl, "Nog niet online. Meestal op vrijdagmiddag rond 13.00 uur.");
  // No moment for stores that don't name one themselves.
  assert.equal(c.stores[1].nl, "Nog niet online.");
  assert.equal(c.stores[1].en, "Not online yet.");
  assert.ok(c.description.length <= 155);
});

test("/volgende-week with some folders out: counts and dates per store, later-this-week offers excluded", () => {
  const c = allStoresNextWeekCopy(
    [
      up("jumbo", 77, "2026-12-14", "2026-12-20"),
      up("plus", 121, "2026-12-16", "2026-12-22"),
      up("lidl", 17, "2026-12-10", "2026-12-13"), // Thursday deals: this week, not next
      up("gall", 30, "2026-12-14", "2027-01-03"), // a drinks shop: not counted
    ],
    wednesday,
  );
  assert.equal(c.online, true);
  assert.match(c.intro.nl.answer, /^Voor volgende week \(week 51\) staan al 198 aanbiedingen online, van Jumbo en PLUS\. /);
  // Only the stores still waiting are in the "expected" sentence.
  assert.match(c.intro.nl.answer, / Albert Heijn publiceert de nieuwe folder meestal op vrijdagmiddag rond 13\.00 uur, Dirk op vrijdag om 18\.00 uur en Hoogvliet op zaterdag\. /);
  assert.match(c.intro.en.answer, /^198 deals are already online for next week \(week 51\), from Jumbo and PLUS\. /);
  const jumbo = c.stores.find((s) => s.store.dbSlug === "jumbo")!;
  assert.equal(jumbo.online, 77);
  assert.equal(jumbo.nl, "77 aanbiedingen online, 14 t/m 20 december");
  assert.equal(c.stores.find((s) => s.store.dbSlug === "lidl")!.online, 0);
  assert.equal(c.faq.nl[1].a, "Jumbo (77) en PLUS (121), samen 198 aanbiedingen.");
  assert.match(c.faq.nl[0].a, /^Albert Heijn publiceert .* Hoogvliet op zaterdag\. Voor Jumbo, Lidl, Aldi, PLUS en DekaMarkt is geen vast moment bekend;/);
  assert.ok(c.description.length <= 155);
  assert.match(c.description, /198 acties van Jumbo en PLUS staan al online\./);
});

test("filterPath: the unfiltered next-week view is /volgende-week, this week stays /", () => {
  assert.equal(filterPath([], [], "upcoming"), "/volgende-week");
  assert.equal(filterPath([], []), "/");
  assert.equal(filterPath([], [], "current"), "/");
  assert.equal(filterPath(["ah"], [], "upcoming"), "/albert-heijn/volgende-week");
});
