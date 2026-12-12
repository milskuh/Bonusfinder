import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkBatches, readInputs, readPromptVersion, splitReusable, writeBatches, writePromptVersion } from "./batches";
import { checkResult, inputHash, normalizeTerms, prompt, promptVersion, type SearchTermsInput } from "./terms";
import { termList, withFix } from "./overrides";

const input: SearchTermsInput = { id: "p1", name: "Coca-Cola", brand: null, description: null, labels: ["Frisdrank"] };

test("normalizeTerms lowercases, trims, squashes spaces and drops duplicates", () => {
  assert.deepEqual(normalizeTerms([" Cola ", "cola", "Soft  drink", "", "FRISDRANK"]), ["cola", "soft drink", "frisdrank"]);
});

test("checkResult accepts a valid result and normalises its terms", () => {
  const r = checkResult(input, { id: "p1", terms: ["Cola", "frisdrank", "cola"] });
  assert.deepEqual(r, { ok: true, value: { id: "p1", terms: ["cola", "frisdrank"] } });
});

test("checkResult rejects a wrong id, no terms, too many or too long terms", () => {
  assert.equal(checkResult(input, { id: "p2", terms: ["cola"] }).ok, false);
  assert.equal(checkResult(input, { id: "p1", terms: [] }).ok, false);
  assert.equal(checkResult(input, { id: "p1", terms: ["  "] }).ok, false);
  assert.equal(checkResult(input, { id: "p1", terms: Array.from({ length: 21 }, (_, i) => `t${i}`) }).ok, false);
  assert.equal(checkResult(input, { id: "p1", terms: ["x".repeat(41)] }).ok, false);
  assert.equal(checkResult(input, { id: "p1" }).ok, false);
});

test("inputHash ignores the id and label order, and changes with the evidence", () => {
  const a = inputHash({ ...input, labels: ["a", "b"] });
  assert.equal(a, inputHash({ ...input, id: "other", labels: ["b", "a"] }));
  assert.notEqual(a, inputHash({ ...input, labels: ["a", "b"], description: "x" }));
});

test("the prompt file loads and its version carries a hash", () => {
  assert.ok(prompt().length > 500);
  assert.match(promptVersion(), /^\d+\+[0-9a-f]{8}$/);
});

test("batches round-trip: valid, missing, invalid and duplicate results", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "search-terms-"));
  const inputs = ["a", "b", "c", "d"].map((id) => ({ ...input, id }));
  assert.deepEqual(writeBatches(inputs, dir, 3), ["batch-001.jsonl", "batch-002.jsonl"]);
  writeFileSync(
    path.join(dir, "results", "batch-001.jsonl"),
    [{ id: "a", terms: ["cola"] }, { id: "b", terms: [] }, { id: "x", terms: ["extra"] }].map((r) => JSON.stringify(r)).join("\n") + "\nnot json\n",
  );
  writeFileSync(path.join(dir, "results", "batch-002.jsonl"), [{ id: "d", terms: ["a"] }, { id: "d", terms: ["b"] }].map((r) => JSON.stringify(r)).join("\n"));
  const check = checkBatches(dir);
  assert.deepEqual([...check.results.keys()], ["a"]);
  assert.deepEqual(check.retry.map((r) => r.id), ["b", "c", "d"]);
  assert.deepEqual(check.retry.slice(1).map((r) => r.error), ["missing", "2 results"]);
  assert.equal(check.perBatch[0].extra, 2); // "x" and the unparsable line
});

test("splitReusable keeps an earlier result only when the product's input is unchanged", () => {
  const earlier = {
    inputs: [{ ...input, id: "a" }, { ...input, id: "b" }, { ...input, id: "c" }],
    results: new Map([["a", { id: "a", terms: ["cola"] }], ["b", { id: "b", terms: ["cola"] }]]),
  };
  const now = [
    { ...input, id: "a" }, // same input, valid result: reused
    { ...input, id: "b", description: "nieuw" }, // input changed: redone
    { ...input, id: "c" }, // no valid result then: redone
    { ...input, id: "d" }, // new product
  ];
  const { reused, fresh } = splitReusable(now, earlier);
  assert.deepEqual(reused.map((i) => i.id), ["a"]);
  assert.deepEqual(fresh.map((i) => i.id), ["b", "c", "d"]);
});

test("writeBatches numbers from `first` and can write reused results alongside", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "search-terms-"));
  const reused = ["a", "b", "c"].map((id) => ({ ...input, id }));
  const results = new Map(reused.map((i) => [i.id, { id: i.id, terms: [`t-${i.id}`] }]));
  assert.deepEqual(writeBatches(reused, dir, 2, 1, results), ["batch-001.jsonl", "batch-002.jsonl"]);
  assert.deepEqual(writeBatches([{ ...input, id: "d" }], dir, 2, 3), ["batch-003.jsonl"]);
  const check = checkBatches(dir);
  assert.deepEqual([...check.results.keys()], ["a", "b", "c"]);
  assert.deepEqual(check.retry, [{ id: "d", batch: "batch-003.jsonl", error: "missing" }]);
  assert.deepEqual(readInputs(dir).map((i) => i.id), ["a", "b", "c", "d"]);
  assert.throws(() => writeBatches([{ ...input, id: "z" }], dir, 2, 4, results), /no result to write for z/);
});

test("the prompt version an export records reads back; none recorded is null", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "search-terms-"));
  assert.equal(readPromptVersion(dir), null);
  writePromptVersion(dir, promptVersion());
  assert.equal(readPromptVersion(dir), promptVersion());
});

test("a one-off fix removes and adds terms, normalised and without duplicates", () => {
  assert.deepEqual(withFix(["siroop", "cassis", "Siroop "]), ["siroop", "cassis"]);
  assert.deepEqual(withFix(["siroop", "cassis"], { add: ["frisdrank", "Cassis"], remove: ["SIROOP"] }), ["cassis", "frisdrank"]);
  assert.deepEqual(withFix(["kip", "pate"], { add: [], remove: ["kip"] }), ["pate"]);
  assert.deepEqual(withFix([], { add: ["water"], remove: [] }), ["water"]);
  assert.deepEqual(termList(" frisdrank, soft drink ,,"), ["frisdrank", "soft drink"]);
  assert.deepEqual(termList(undefined), []);
});
