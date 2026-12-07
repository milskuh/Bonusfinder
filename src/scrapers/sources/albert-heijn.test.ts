// Unit tests for the Albert Heijn scraper's date handling. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { asDate, parseBonusGroup } from "./albert-heijn";

const iso = (d: Date | null) => d?.toISOString() ?? null;

// --- asDate: Dutch calendar days, not machine-local or UTC ones ------------

test("asDate: winter (CET, UTC+1) start and end of day", () => {
  assert.equal(iso(asDate("2026-12-07")), "2026-12-06T23:00:00.000Z"); // Mon 00:00 NL
  assert.equal(iso(asDate("2026-12-13", true)), "2026-12-13T22:59:59.000Z"); // Sun 23:59:59 NL
  assert.equal(iso(asDate("2027-01-01")), "2026-12-31T23:00:00.000Z"); // across the year end
});

test("asDate: summer (CEST, UTC+2) start and end of day", () => {
  assert.equal(iso(asDate("2026-07-27")), "2026-07-26T22:00:00.000Z"); // Mon 00:00 NL
  assert.equal(iso(asDate("2026-08-02", true)), "2026-08-02T21:59:59.000Z"); // Sun 23:59:59 NL
});

test("asDate: DST change days use that day's own offset", () => {
  // 2026-03-29: clocks go forward at 02:00. Midnight is still CET, 23:59:59 is CEST.
  assert.equal(iso(asDate("2026-03-29")), "2026-03-28T23:00:00.000Z");
  assert.equal(iso(asDate("2026-03-29", true)), "2026-03-29T21:59:59.000Z");
  // 2026-10-25: clocks go back at 03:00. Midnight is still CEST, 23:59:59 is CET.
  assert.equal(iso(asDate("2026-10-25")), "2026-10-24T22:00:00.000Z");
  assert.equal(iso(asDate("2026-10-25", true)), "2026-10-25T22:59:59.000Z");
});

test("asDate: a Sunday-ending offer is over once it is Monday in the Netherlands", () => {
  const end = asDate("2026-12-13", true)!; // Sunday, winter
  assert.ok(end > new Date("2026-12-13T22:30:00Z"), "still on at Sun 23:30 NL");
  assert.ok(end < new Date("2026-12-13T23:30:00Z"), "over at Mon 00:30 NL");

  const summerEnd = asDate("2026-08-02", true)!; // Sunday, summer
  assert.ok(summerEnd > new Date("2026-08-02T21:30:00Z"), "still on at Sun 23:30 NL");
  assert.ok(summerEnd < new Date("2026-08-02T22:30:00Z"), "over at Mon 00:30 NL");
});

test("asDate: result does not depend on the machine timezone", () => {
  const saved = process.env.TZ;
  try {
    for (const tz of ["UTC", "America/New_York", "Asia/Tokyo", "Europe/Amsterdam"]) {
      process.env.TZ = tz;
      assert.equal(iso(asDate("2026-12-13", true)), "2026-12-13T22:59:59.000Z", tz);
      assert.equal(iso(asDate("2026-07-27")), "2026-07-26T22:00:00.000Z", tz);
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});

test("asDate: missing or malformed input is null", () => {
  assert.equal(asDate(undefined), null);
  assert.equal(asDate(""), null);
  assert.equal(asDate("not a date"), null);
  assert.equal(asDate("2026-02-30"), null);
  assert.equal(asDate("2026-13-01", true), null);
  assert.equal(asDate("2026-12-07T10:00:00Z"), null);
});

// --- parseBonusGroup carries the Dutch window through ----------------------

test("parseBonusGroup: validity window is the Dutch Mon 00:00 → Sun 23:59:59", () => {
  const winter = parseBonusGroup({
    segmentDescription: "Alle Beemster",
    validityPeriod: { start: "2026-12-07", end: "2026-12-13" },
  })!;
  assert.equal(iso(winter.validFrom), "2026-12-06T23:00:00.000Z");
  assert.equal(iso(winter.validUntil), "2026-12-13T22:59:59.000Z");

  // Falls back to bonusStartDate / bonusEndDate when there's no validityPeriod.
  const summer = parseBonusGroup({
    segmentDescription: "Alle Beemster",
    bonusStartDate: "2026-07-27",
    bonusEndDate: "2026-08-02",
  })!;
  assert.equal(iso(summer.validFrom), "2026-07-26T22:00:00.000Z");
  assert.equal(iso(summer.validUntil), "2026-08-02T21:59:59.000Z");
});
