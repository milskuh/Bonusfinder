// Unit tests for local-basket.ts. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BASKET_LINES_MAX,
  addLocalBasketLine,
  basketMergePlan,
  parseLocalBasket,
  removeLocalBasketLine,
  serializeLocalBasket,
  setLocalBasketQuantity,
} from "./local-basket";

// Real-shaped cuids (25 characters).
const id = (n: number) => `cm${String(n).padStart(23, "0")}`;
const A = id(1);
const B = id(2);
const C = id(3);
const line = (productId: string, quantity = 1) => ({ productId, quantity });

test("parse: nothing stored, or anything unreadable, is an empty basket", () => {
  for (const raw of [null, undefined, "", "{", "null", "[]", '{"items":[]}', '{"v":2,"items":[{"id":"' + A + '","q":1}]}', '{"v":1,"items":"x"}']) {
    assert.deepEqual(parseLocalBasket(raw), [], String(raw));
  }
});

test("parse: keeps valid lines in order, drops bad ids, bad quantities and doubles", () => {
  const raw = JSON.stringify({
    v: 1,
    items: [
      { id: B, q: 2 },
      { id: "nope", q: 1 },
      { id: A, q: 0 },
      { id: A, q: "3" },
      { id: C, q: 2.7 },
      { id: B, q: 5 },
      { id: A, q: 500 },
      null,
    ],
  });
  assert.deepEqual(parseLocalBasket(raw), [line(B, 2), line(C, 2), line(A, 99)]);
});

test("serialize and parse round-trip, at most the maximum", () => {
  assert.deepEqual(parseLocalBasket(serializeLocalBasket([])), []);
  assert.equal(serializeLocalBasket([line(A, 2)]), `{"v":1,"items":[{"id":"${A}","q":2}]}`);
  const many = Array.from({ length: BASKET_LINES_MAX + 5 }, (_, i) => line(id(i), 1));
  const back = parseLocalBasket(serializeLocalBasket(many));
  assert.equal(back.length, BASKET_LINES_MAX);
  assert.equal(back[0].productId, id(0));
});

test("add: at the end with quantity 1; a known product changes nothing", () => {
  assert.deepEqual(addLocalBasketLine([], A), { lines: [line(A)], added: true, full: false });
  assert.deepEqual(addLocalBasketLine([line(A, 3)], B), { lines: [line(A, 3), line(B)], added: true, full: false });
  assert.deepEqual(addLocalBasketLine([line(A, 3)], A), { lines: [line(A, 3)], added: false, full: false });
});

test("add: a full basket stays full", () => {
  const full = Array.from({ length: BASKET_LINES_MAX }, (_, i) => line(id(i)));
  const r = addLocalBasketLine(full, id(999));
  assert.equal(r.added, false);
  assert.equal(r.full, true);
  assert.equal(r.lines.length, BASKET_LINES_MAX);
  assert.equal(addLocalBasketLine(full.slice(1), id(999)).added, true);
});

test("setQuantity: kept from 1 to 99; unknown product changes nothing", () => {
  assert.deepEqual(setLocalBasketQuantity([line(A), line(B)], B, 4), [line(A), line(B, 4)]);
  assert.deepEqual(setLocalBasketQuantity([line(A, 2)], A, 0), [line(A, 1)]);
  assert.deepEqual(setLocalBasketQuantity([line(A, 2)], A, 150), [line(A, 99)]);
  assert.deepEqual(setLocalBasketQuantity([line(A, 2)], B, 5), [line(A, 2)]);
});

test("remove", () => {
  assert.deepEqual(removeLocalBasketLine([line(A), line(B)], A), [line(B)]);
  assert.deepEqual(removeLocalBasketLine([line(B)], A), [line(B)]);
});

test("merge plan: new lines, higher quantity wins, account keeps more", () => {
  const plan = basketMergePlan(
    [line(A, 3), line(B, 1), line(C, 2)],
    [line(A, 1), line(B, 4)],
  );
  assert.deepEqual(plan, { create: [line(C, 2)], update: [line(A, 3)] });
});

test("merge plan: empty sides, equal quantities, bad and double lines, cap", () => {
  assert.deepEqual(basketMergePlan([], [line(A)]), { create: [], update: [] });
  assert.deepEqual(basketMergePlan([line(A, 2)], []), { create: [line(A, 2)], update: [] });
  assert.deepEqual(basketMergePlan([line(A, 2)], [line(A, 2)]), { create: [], update: [] });
  assert.deepEqual(basketMergePlan([line("bad", 2), line(A, 0), line(B, 2), line(B, 5)], []), {
    create: [line(B, 2)],
    update: [],
  });
  const many = Array.from({ length: 150 }, (_, i) => line(id(i), 1));
  assert.equal(basketMergePlan(many, []).create.length, BASKET_LINES_MAX);
  assert.equal(basketMergePlan([line(A), line(B), line(C)], [], 2).create.length, 2);
});
