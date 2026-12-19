// The golden pair set for productMatchKey (product-match.golden.json): pairs of
// real product labels from the database, each judged "same article" or not, plus
// a few labels written for the test to cover other size notations. The doubtful
// pairs were decided by the owner; the rules behind them are in reviewRules.
//   * Precision: no pair judged different may share a key. It must stay at 100%:
//     a false match shows a shopper the wrong price.
//   * Recall: the share of same-article pairs that do share a key. RECALL_FLOOR
//     is the current value. A change to the key may raise it, never lower it;
//     raise the floor with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { productMatchKey, type ProductIdentity } from "./product-match";

/** One side of a pair: a label as the database holds it, or ("variant") one written for the test. */
interface GoldenLabel extends ProductIdentity {
  productId: string | null;
  origin: "db" | "variant";
  nameBrand: string | null;
  category: string;
  stores: string[];
}

interface GoldenPair {
  id: string;
  kind: string;
  same: boolean;
  reason: string;
  a: GoldenLabel;
  b: GoldenLabel;
}

interface GoldenSet {
  version: number;
  reviewed: string;
  reviewRules: string[];
  pairs: GoldenPair[];
}

const golden = JSON.parse(readFileSync(join(__dirname, "product-match.golden.json"), "utf8")) as GoldenSet;

/** Recall of the current key on this set: 7 of 41 pairs (17,1%) on 19 December 2026. */
const RECALL_FLOOR = 0.17;

/** Why two labels are one article. */
const SAME_KINDS = new Set([
  "spelling",
  "word-order",
  "synonym",
  "plain-variant",
  "weight-noise",
  "fresh-store-label",
  "loose-price-unit",
  "size-notation",
  "brand-in-name",
]);

/** Why two labels are two articles. */
const DIFFERENT_KINDS = new Set([
  "size",
  "multipack",
  "variant",
  "organic",
  "flavour",
  "house-brand",
  "processed-store-label",
  "brand-vs-unbranded",
  "range",
]);

const UNITS = new Set(["kg", "l", "stuk"]);
const FRESH_CATEGORIES = new Set(["GROENTE", "FRUIT"]);
const ORGANIC = /\bbio\b|\bbiologisch/i;

/** The pack-size half of a match key; "" when the label has none. */
const sizeOf = (l: GoldenLabel): string => productMatchKey(l).split("|")[1];

const sameKey = (p: GoldenPair): boolean => productMatchKey(p.a) === productMatchKey(p.b);

test("golden set: enough pairs, each well-formed", () => {
  const ids = new Set<string>();
  for (const p of golden.pairs) {
    assert.ok(!ids.has(p.id), `duplicate pair id ${p.id}`);
    ids.add(p.id);
    assert.ok(p.reason.trim().length > 0, `${p.id}: no reason`);
    assert.ok((p.same ? SAME_KINDS : DIFFERENT_KINDS).has(p.kind), `${p.id}: kind "${p.kind}" with same=${p.same}`);
    for (const l of [p.a, p.b]) {
      assert.ok(l.name.trim().length > 0, `${p.id}: empty name`);
      if (l.origin === "db") {
        assert.ok(l.productId, `${p.id}: database label without productId`);
      } else {
        assert.equal(l.origin, "variant", `${p.id}: unknown origin`);
        assert.equal(l.productId, null, `${p.id}: written label with a productId`);
      }
      if (l.contentUnit != null) assert.ok(UNITS.has(l.contentUnit), `${p.id}: unit ${l.contentUnit}`);
      if (l.contentAmount != null) assert.ok(l.contentAmount > 0, `${p.id}: amount ${l.contentAmount}`);
    }
    assert.ok(p.a.origin === "db" || p.b.origin === "db", `${p.id}: no database label`);
    assert.notDeepEqual(p.a, p.b, `${p.id}: the two labels are identical`);
  }
  const different = golden.pairs.filter((p) => !p.same).length;
  assert.ok(golden.pairs.length >= 60, `only ${golden.pairs.length} pairs`);
  assert.ok(different >= 25, `only ${different} must-not-match pairs`);
});

test("golden set: a same-article pair has a pack size on both labels", () => {
  const missing = golden.pairs.filter((p) => p.same && (!sizeOf(p.a) || !sizeOf(p.b))).map((p) => p.id);
  assert.deepEqual(missing, []);
});

test("golden set: the fresh-produce rule covers only unprocessed, non-organic fruit and vegetables", () => {
  for (const p of golden.pairs.filter((x) => x.kind === "fresh-store-label" || x.kind === "loose-price-unit")) {
    for (const l of [p.a, p.b]) {
      assert.ok(FRESH_CATEGORIES.has(l.category), `${p.id}: "${l.name}" is ${l.category}`);
      assert.ok(!ORGANIC.test(l.name), `${p.id}: "${l.name}" is organic`);
    }
  }
  // The rule's edges stay in the set: processed produce and organic produce with a store label.
  assert.ok(golden.pairs.filter((p) => p.kind === "processed-store-label").length >= 2);
  assert.ok(golden.pairs.some((p) => p.kind === "organic" && [p.a, p.b].some((l) => FRESH_CATEGORIES.has(l.category))));
});

test("precision: no pair of two different articles shares a match key", () => {
  const falseMatches = golden.pairs
    .filter((p) => !p.same && sameKey(p))
    .map((p) => `${p.id}: ${productMatchKey(p.a)}`);
  assert.deepEqual(falseMatches, []);
});

test("recall: same-article pairs that share a match key stay at or above the floor", (t) => {
  const same = golden.pairs.filter((p) => p.same);
  const hits = same.filter(sameKey);
  const recall = hits.length / same.length;

  const byKind = new Map<string, { total: number; hits: number }>();
  for (const p of same) {
    const k = byKind.get(p.kind) ?? { total: 0, hits: 0 };
    k.total++;
    if (sameKey(p)) k.hits++;
    byKind.set(p.kind, k);
  }
  t.diagnostic(`recall ${hits.length}/${same.length} = ${(recall * 100).toFixed(1)}% (floor ${RECALL_FLOOR * 100}%)`);
  for (const [kind, k] of byKind) t.diagnostic(`  ${kind}: ${k.hits}/${k.total}`);

  assert.ok(recall >= RECALL_FLOOR, `recall ${recall.toFixed(3)} fell below the floor ${RECALL_FLOOR}`);
});
