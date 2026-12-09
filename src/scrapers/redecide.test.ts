// Tests for the stored-product decision shared by db:recategorize and the scrape.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Category, CategorySource } from "@prisma/client";
import { inputHash } from "./classifier/classify";
import { storedEvidence } from "./classifier/stored-evidence";
import { CONFIDENCE_SCORE } from "./decide";
import { changes, decideStored, type StoredClassification } from "./redecide";

const product = {
  id: "p1", name: "Jumbo Oosterse maaltijden", brand: null, description: null, subcategory: null,
  category: Category.OVERIG, categorySource: CategorySource.rule, categoryConfidence: null,
};
// Jumbo keeps no label in Product.subcategory, so without a dump there is no label.
const ev = storedEvidence({ ...product, offers: [{ storeCategory: null, supermarket: { slug: "jumbo" } }] }, new Map());
const cached = (over: Partial<StoredClassification> = {}): StoredClassification => ({
  inputHash: inputHash(ev.input), category: Category.MAALTIJDEN, isFood: true, confidence: "high", outsideAllowed: null, reason: "Ready meals.", ...over,
});

test("decideStored: no pin, label or cached result → rule (callers don't write it)", () => {
  const r = decideStored(product, ev, true, undefined, undefined);
  assert.equal(r.toSource, CategorySource.rule);
  assert.equal(r.confidence, null);
  assert.equal(r.stale, false);
});

test("decideStored: a cached result decides → llm, with its confidence score", () => {
  const r = decideStored(product, ev, true, cached({ confidence: "medium" }), undefined);
  assert.equal(r.to, Category.MAALTIJDEN);
  assert.equal(r.toSource, CategorySource.llm);
  assert.equal(r.confidence, CONFIDENCE_SCORE.medium);
  assert.equal(r.reason, "Ready meals.");
  assert.equal(r.stale, false);
  assert.ok(changes(r));
});

test("decideStored: low confidence → OVERIG", () => {
  const r = decideStored(product, ev, true, cached({ confidence: "low" }), undefined);
  assert.equal(r.to, Category.OVERIG);
  assert.equal(r.toSource, CategorySource.llm);
});

test("decideStored: a manual pin wins over the classifier", () => {
  const r = decideStored(product, ev, true, cached(), Category.DIEPVRIES);
  assert.equal(r.to, Category.DIEPVRIES);
  assert.equal(r.toSource, CategorySource.manual);
  assert.equal(r.confidence, null);
  assert.equal(r.conflict, null);
});

test("decideStored: a result made from other evidence is marked stale but still used", () => {
  const r = decideStored(product, ev, true, cached({ inputHash: "different" }), undefined);
  assert.equal(r.stale, true);
  assert.equal(r.toSource, CategorySource.llm);
});

test("changes: nothing to write when category, source and confidence already match", () => {
  const r = decideStored(
    { ...product, category: Category.MAALTIJDEN, categorySource: CategorySource.llm, categoryConfidence: CONFIDENCE_SCORE.high },
    ev, true, cached(), undefined,
  );
  assert.equal(changes(r), false);
});
