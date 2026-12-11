// Unit tests for the relative scrape check. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { countRunning, dropVerdict } from "./ingestion-health";

const NOW = new Date("2026-12-09T12:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

test("countRunning counts only offers whose window covers now", () => {
  const offers = [
    { validFrom: day("2026-12-07"), validUntil: day("2026-12-13") }, // this week
    { validFrom: day("2026-12-14"), validUntil: day("2026-12-20") }, // next week, published early
    { validFrom: day("2026-12-01"), validUntil: day("2026-12-06") }, // already over
    { validFrom: day("2026-12-09"), validUntil: day("2026-12-09") }, // starts and ends today (midnight)
  ];
  assert.equal(countRunning(offers, NOW), 1);
  // Bounds are inclusive.
  assert.equal(countRunning([{ validFrom: NOW, validUntil: NOW }], NOW), 1);
});

test("a normal run is not a drop", () => {
  assert.deepEqual(dropVerdict(290, [300, 310, 295]), { dropped: false, median: 300 });
});

test("a run below half the recent median is a drop", () => {
  assert.deepEqual(dropVerdict(60, [300, 310, 295, 305]), { dropped: true, median: 302.5 });
});

test("exactly half the median is not a drop", () => {
  assert.equal(dropVerdict(150, [300, 300, 300]).dropped, false);
  assert.equal(dropVerdict(149, [300, 300, 300]).dropped, true);
});

test("no verdict with fewer than three earlier runs", () => {
  assert.deepEqual(dropVerdict(0, []), { dropped: false, median: null });
  assert.deepEqual(dropVerdict(10, [300, 300]), { dropped: false, median: null });
});

test("only the seven most recent runs count", () => {
  // Newest first: seven runs around 100, then older runs around 1000 that must be ignored.
  const earlier = [100, 105, 95, 100, 102, 98, 101, 1000, 1000, 1000];
  assert.deepEqual(dropVerdict(90, earlier), { dropped: false, median: 100 });
});

test("one odd run in the baseline does not move the median", () => {
  assert.equal(dropVerdict(280, [300, 20, 310, 295, 305]).median, 300);
});

test("after a lasting drop the median follows and the warning stops", () => {
  // The store's ad shrank to ~120 for good. Drops stay in the baseline, so after
  // four smaller runs the median is ~120 and the fifth is no longer flagged.
  assert.equal(dropVerdict(120, [118, 121, 119, 300, 300, 300, 300]).dropped, true);
  assert.equal(dropVerdict(120, [118, 121, 119, 122, 300, 300, 300]).dropped, false);
});
