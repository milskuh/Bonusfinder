// Unit tests for the duplicate-offer finder. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findDuplicateOffers, type DedupeCandidate } from "./offer-dedupe";

function row(id: string, over: Partial<DedupeCandidate> = {}): DedupeCandidate {
  return {
    id,
    supermarketId: "ah",
    productId: "p1",
    offerText: "2 VOOR 3.00",
    salePrice: "3",
    validFrom: new Date("2026-12-07T00:00:00Z"),
    createdAt: new Date("2026-12-06T02:00:00Z"),
    ...over,
  };
}

test("the same offer stored with UTC and with Dutch midnight is one duplicate pair; the newer row stays", () => {
  const old = row("old");
  const fresh = row("fresh", {
    validFrom: new Date("2026-12-06T23:00:00Z"),
    createdAt: new Date("2026-12-08T00:20:00Z"),
  });
  const groups = findDuplicateOffers([old, fresh]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].keep.id, "fresh");
  assert.deepEqual(
    groups[0].remove.map((r) => r.id),
    ["old"],
  );
});

test("different label, price, product, store or week is not a duplicate", () => {
  const groups = findDuplicateOffers([
    row("a"),
    row("b", { offerText: "1+1 GRATIS" }),
    row("c", { salePrice: "2.5" }),
    row("d", { productId: "p2" }),
    row("e", { supermarketId: "jumbo" }),
    row("f", { validFrom: new Date("2026-12-14T00:00:00Z") }),
  ]);
  assert.deepEqual(groups, []);
});

test("three copies keep one and remove two", () => {
  const groups = findDuplicateOffers([
    row("x", { createdAt: new Date("2026-12-01T00:00:00Z") }),
    row("y", { createdAt: new Date("2026-12-03T00:00:00Z") }),
    row("z", { createdAt: new Date("2026-12-02T00:00:00Z") }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].keep.id, "y");
  assert.deepEqual(
    groups[0].remove.map((r) => r.id).sort(),
    ["x", "z"],
  );
});

test("offers without a label or price are compared on what they have", () => {
  const groups = findDuplicateOffers([
    row("a", { offerText: null, salePrice: null }),
    row("b", { offerText: null, salePrice: null, validFrom: new Date("2026-12-06T23:00:00Z") }),
  ]);
  assert.equal(groups.length, 1);
});
