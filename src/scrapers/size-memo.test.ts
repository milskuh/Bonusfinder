// Unit tests for size-memo.ts. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECHECK_DAYS, SizeMemo, memoKey } from "./size-memo";

const NOW = new Date("2026-12-18T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 864e5);

test("memoKey ignores case and spacing", () => {
  assert.equal(memoKey("  Alle AH  Stamppotten "), "alle ah stamppotten");
});

test("an unknown deal is not known", () => {
  assert.deepEqual(new SizeMemo("ah", [], NOW).lookup("Alle AH Stamppotten"), { known: false });
});

test("a remembered size and a remembered 'no one size'", () => {
  const memo = new SizeMemo(
    "ah",
    [
      { key: "alle ah stamppotten", contentAmount: 0.5, contentUnit: "kg", checkedAt: daysAgo(3) },
      { key: "ah scharrelkipkluifjes, -hapjes of -vleugels", contentAmount: null, contentUnit: null, checkedAt: daysAgo(3) },
    ],
    NOW,
  );
  assert.deepEqual(memo.lookup("Alle AH Stamppotten"), { known: true, size: { contentAmount: 0.5, contentUnit: "kg" } });
  assert.deepEqual(memo.lookup("AH Scharrelkipkluifjes, -hapjes of -vleugels"), { known: true, size: null });
});

test("an answer older than RECHECK_DAYS is asked again", () => {
  const memo = new SizeMemo(
    "ah",
    [{ key: "alle ah stamppotten", contentAmount: 0.5, contentUnit: "kg", checkedAt: daysAgo(RECHECK_DAYS + 1) }],
    NOW,
  );
  assert.deepEqual(memo.lookup("Alle AH Stamppotten"), { known: false });
});

test("what this scrape learned is known at once and is what gets saved", () => {
  const memo = new SizeMemo("ah", [], NOW);
  memo.remember("Pepsi, Rivella of 7UP 1.5 literflessen 4-pack", { contentAmount: 6, contentUnit: "l" });
  memo.remember("Alle AH Gesneden verspakketten", null);

  assert.deepEqual(memo.lookup("pepsi, rivella of 7up 1.5 literflessen 4-pack"), {
    known: true,
    size: { contentAmount: 6, contentUnit: "l" },
  });
  assert.deepEqual(memo.changes(), [
    { key: "pepsi, rivella of 7up 1.5 literflessen 4-pack", contentAmount: 6, contentUnit: "l", checkedAt: NOW },
    { key: "alle ah gesneden verspakketten", contentAmount: null, contentUnit: null, checkedAt: NOW },
  ]);
});

test("nothing learned, nothing to save", () => {
  const memo = new SizeMemo("ah", [{ key: "x", contentAmount: 1, contentUnit: "l", checkedAt: daysAgo(1) }], NOW);
  memo.lookup("x");
  assert.deepEqual(memo.changes(), []);
});
