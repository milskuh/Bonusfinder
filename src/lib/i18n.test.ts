// Unit tests for the i18n date helpers. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMonth } from "./i18n";

const NOW = new Date("2026-12-10T12:00:00Z");

test("formatMonth: the month in the viewer's language, the year only when it isn't this year's", () => {
  assert.equal(formatMonth("nl", new Date("2026-09-16T08:00:00Z"), NOW), "september");
  assert.equal(formatMonth("en", new Date("2026-09-16T08:00:00Z"), NOW), "September");
  assert.equal(formatMonth("nl", new Date("2025-12-16T08:00:00Z"), NOW), "december 2025");
});

test("formatMonth: Dutch time, so 31 October 23:30 in Amsterdam is still October", () => {
  assert.equal(formatMonth("nl", new Date("2026-10-31T22:30:00Z"), NOW), "oktober");
  assert.equal(formatMonth("nl", new Date("2026-10-31T23:30:00Z"), NOW), "november");
});
