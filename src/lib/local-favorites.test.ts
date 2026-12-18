// Unit tests for local-favorites.ts. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_LOCAL_FAVORITES,
  addLocalFavorite,
  idsToMerge,
  isProductId,
  parseLocalFavorites,
  removeLocalFavorite,
  serializeLocalFavorites,
} from "./local-favorites";

// Real-shaped cuids (25 characters).
const id = (n: number) => `cm${String(n).padStart(23, "0")}`;
const A = id(1);
const B = id(2);
const C = id(3);

test("isProductId: cuids only", () => {
  assert.equal(isProductId(A), true);
  assert.equal(isProductId("cmj3x9q0a0001abcdefghijkl"), true);
  for (const bad of ["", "abc", "x".repeat(25), `${A}-`, 123, null, undefined, "C" + A.slice(1)]) {
    assert.equal(isProductId(bad), false, String(bad));
  }
});

test("parse: nothing stored, or anything unreadable, is an empty list", () => {
  for (const raw of [null, undefined, "", "{", "null", "[]", "42", '{"ids":[]}', '{"v":2,"ids":["' + A + '"]}', '{"v":1,"ids":"x"}']) {
    assert.deepEqual(parseLocalFavorites(raw), [], String(raw));
  }
});

test("parse: keeps valid ids in order, drops the rest and doubles", () => {
  const raw = JSON.stringify({ v: 1, ids: [B, "nope", A, 7, B, null, C] });
  assert.deepEqual(parseLocalFavorites(raw), [B, A, C]);
});

test("serialize and parse round-trip, at most the maximum", () => {
  assert.deepEqual(parseLocalFavorites(serializeLocalFavorites([])), []);
  assert.deepEqual(parseLocalFavorites(serializeLocalFavorites([A])), [A]);
  const many = Array.from({ length: MAX_LOCAL_FAVORITES + 5 }, (_, i) => id(i));
  const back = parseLocalFavorites(serializeLocalFavorites(many));
  assert.equal(back.length, MAX_LOCAL_FAVORITES);
  assert.equal(back[0], id(0));
  assert.equal(serializeLocalFavorites([A]), `{"v":1,"ids":["${A}"]}`);
});

test("add: newest first; a known id changes nothing", () => {
  assert.deepEqual(addLocalFavorite([], A), { ids: [A], added: true, full: false });
  assert.deepEqual(addLocalFavorite([A], B), { ids: [B, A], added: true, full: false });
  assert.deepEqual(addLocalFavorite([B, A], A), { ids: [B, A], added: false, full: false });
});

test("add: a full list stays full", () => {
  const full = Array.from({ length: MAX_LOCAL_FAVORITES }, (_, i) => id(i));
  const r = addLocalFavorite(full, id(999));
  assert.equal(r.added, false);
  assert.equal(r.full, true);
  assert.equal(r.ids.length, MAX_LOCAL_FAVORITES);
  // One less than full still takes one.
  assert.equal(addLocalFavorite(full.slice(1), id(999)).added, true);
});

test("remove", () => {
  assert.deepEqual(removeLocalFavorite([B, A], A), [B]);
  assert.deepEqual(removeLocalFavorite([B], A), [B]);
  assert.deepEqual(removeLocalFavorite([], A), []);
});

test("idsToMerge: only what the account lacks, newest first, deduped, capped", () => {
  assert.deepEqual(idsToMerge([], [A]), []);
  assert.deepEqual(idsToMerge([A], []), [A]);
  assert.deepEqual(idsToMerge([C, B, A, C], [B]), [C, A]);
  assert.deepEqual(idsToMerge([A, "bad"], []), [A]);
  const many = Array.from({ length: 300 }, (_, i) => id(i));
  assert.equal(idsToMerge(many, []).length, MAX_LOCAL_FAVORITES);
  assert.deepEqual(idsToMerge([A, B, C], [], 2), [A, B]);
});
