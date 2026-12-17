// How the feed moves the URL after a filter change, and the hand-off to the
// next page's feed (feed-handoff.ts). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterPath } from "@/lib/seo";
import {
  clearFeedHandoff,
  feedUrlAction,
  peekFeedHandoff,
  pendingFeedHandoff,
  setFeedHandoff,
  type FeedHandoff,
} from "./feed-handoff";

test("a filter that leads to another page navigates; search and sort on the same page rewrite", () => {
  // The pages the cases below land on.
  assert.equal(filterPath([], ["KAAS"]), "/kaas");
  assert.equal(filterPath([], ["KAAS", "KOFFIE"]), null);
  assert.equal(filterPath(["ah"], [], "upcoming"), "/albert-heijn/volgende-week");
  // "/" → Kaas: /kaas is its own page (comparison, figures, FAQ).
  assert.equal(feedUrlAction(filterPath([], ["KAAS"]) ?? "/", "/", null), "navigate");
  // /kaas → Koffie instead.
  assert.equal(feedUrlAction(filterPath([], ["KOFFIE"]) ?? "/", "/kaas", null), "navigate");
  // /kaas → Kaas and Koffie: no page of its own, so "/?categories=…".
  assert.equal(feedUrlAction(filterPath([], ["KAAS", "KOFFIE"]) ?? "/", "/kaas", null), "navigate");
  // On "/", several categories stay on "/".
  assert.equal(feedUrlAction(filterPath([], ["KAAS", "KOFFIE"]) ?? "/", "/", null), "rewrite");
  // A search term or sort on /kaas (also on /kaas?pagina=2) keeps the path.
  assert.equal(feedUrlAction(filterPath([], ["KAAS"]) ?? "/", "/kaas", null), "rewrite");
  // /albert-heijn → next week is /albert-heijn/volgende-week, a page of its own.
  assert.equal(feedUrlAction(filterPath(["ah"], [], "upcoming") ?? "/", "/albert-heijn", null), "navigate");
});

test("while a navigation is on its way, every change goes through the router", () => {
  // Back to the page you are on (cancels the pending one).
  assert.equal(feedUrlAction("/kaas", "/kaas", "/koffie"), "navigate");
  // A search term typed meanwhile must reach the page you are going to.
  assert.equal(feedUrlAction("/koffie", "/kaas", "/koffie"), "navigate");
});

const handoff = (path: string, at: number): FeedHandoff => ({
  path,
  at,
  rawQuery: "",
  query: "",
  sort: "newest",
  timeframe: "current",
  categories: ["KOFFIE"],
  supermarkets: [],
  heroShown: true,
});

test("only a fresh hand-off for this page's path is taken", () => {
  const h = handoff("/koffie", 1_000);
  setFeedHandoff(h);
  assert.equal(peekFeedHandoff("/koffie", 2_000), h);
  assert.equal(peekFeedHandoff("/kaas", 2_000), null, "another page");
  assert.equal(peekFeedHandoff("/koffie", 20_000), null, "a navigation that never landed");
  // Peeking doesn't consume it: React may run a state initializer twice.
  assert.equal(pendingFeedHandoff(), h);
  clearFeedHandoff();
});

test("clearing a hand-off leaves a newer one alone", () => {
  const older = handoff("/koffie", 1_000);
  const newer = handoff("/vis", 1_100);
  setFeedHandoff(older);
  setFeedHandoff(newer);
  clearFeedHandoff(older);
  assert.equal(pendingFeedHandoff(), newer);
  clearFeedHandoff(newer);
  assert.equal(pendingFeedHandoff(), null);
});
