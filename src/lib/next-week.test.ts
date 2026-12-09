import { test } from "node:test";
import assert from "node:assert/strict";
import { nextWeekCopy } from "./next-week";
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
