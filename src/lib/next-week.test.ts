import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFolderWindow, nextWeekCopy } from "./next-week";
import { nextWeekFaq } from "./landing-copy";
import { storeByDbSlug } from "./seo";
import type { NextWeekData } from "./queries/landing";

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
  assert.equal(c.title, "AH bonus volgende week (14 t/m 20 december) | Bonusfinder");
  assert.equal(c.intro.nl.h1, "Albert Heijn bonus volgende week: 14 t/m 20 december 2026");
  assert.match(c.intro.nl.answer, /^Albert Heijn heeft voor volgende week \(week 51, 14 t\/m 20 december 2026\) al 120 bonusaanbiedingen online\./);
  assert.ok(c.description.length <= 160);
});

test("not online yet: says when the folder is expected, no dates", () => {
  const c = nextWeekCopy(ah, data(), wednesday);
  assert.equal(c.online, false);
  assert.equal(c.title, "AH bonus volgende week | Bonusfinder");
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
