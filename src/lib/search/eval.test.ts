import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { formatReport, relevantSets, score, scoreQuery, type GoldenQueries, type Snapshot } from "./eval";

const snapshot: Snapshot = {
  takenAt: "2026-12-12T00:00:00.000Z",
  rule: "test",
  products: [
    { id: "coke", name: "Coca-Cola", brand: "Coca-Cola", nameEn: "Coca-Cola", category: "SODA", stores: ["ah"] },
    { id: "pepsi", name: "Pepsi Max", brand: "Pepsi", nameEn: null, category: "SODA", stores: ["jumbo"] },
    { id: "milka", name: "Milka chocoladereep", brand: "Milka", nameEn: "Chocolate bar", category: "SNACKS_SNOEP", stores: ["plus"] },
    { id: "rucola", name: "Rucola", brand: null, nameEn: "Rocket", category: "GROENTE", stores: ["plus"] },
  ],
};

const golden: GoldenQueries = {
  version: 1,
  snapshot: snapshot.takenAt,
  reviewed: false,
  queries: [
    { q: "cola", kind: "type", relevant: ["coke", "pepsi"], reported: true },
    { q: "chocolade", kind: "type", relevant: ["milka"] },
    { q: "chocolate", kind: "english", sameAs: "chocolade" },
    { q: "ei", kind: "type", relevant: [] },
  ],
};

test("relevantSets resolves sameAs to the target's judgement", () => {
  const sets = relevantSets(golden);
  assert.deepEqual([...sets.get("chocolate")!], ["milka"]);
  assert.equal(sets.get("ei")!.size, 0);
});

test("relevantSets rejects broken sets", () => {
  const dup = { ...golden, queries: [...golden.queries, { q: "cola", kind: "type" as const, relevant: [] }] };
  assert.throws(() => relevantSets(dup), /appears twice/);
  const chain = { ...golden, queries: [...golden.queries, { q: "choc", kind: "typing" as const, sameAs: "chocolate" }] };
  assert.throws(() => relevantSets(chain), /itself a sameAs/);
  const missing = { ...golden, queries: [{ q: "x", kind: "type" as const, sameAs: "nope" }] };
  assert.throws(() => relevantSets(missing), /not in the set/);
  const neither = { ...golden, queries: [{ q: "x", kind: "type" as const }] };
  assert.throws(() => relevantSets(neither), /neither/);
});

test("scoreQuery counts wrong and missed, ignores ids outside the snapshot", () => {
  const ids = new Set(snapshot.products.map((p) => p.id));
  const s = scoreQuery({ q: "cola", kind: "type" }, ["coke", "milka", "rucola", "elsewhere", "coke"], new Set(["coke", "pepsi"]), ids);
  assert.equal(s.results, 3);
  assert.equal(s.found, 1);
  assert.deepEqual(s.wrong, ["milka", "rucola"]);
  assert.deepEqual(s.missed, ["pepsi"]);
  assert.equal(s.precision, 1 / 3);
  assert.equal(s.recall, 1 / 2);
});

test("scoreQuery: nothing returned and nothing relevant has no precision or recall", () => {
  const s = scoreQuery({ q: "ei", kind: "type" }, [], new Set(), new Set(["coke"]));
  assert.equal(s.precision, null);
  assert.equal(s.recall, null);
  assert.equal(s.wrong.length + s.missed.length, 0);
});

test("score pools totals, per kind and for reported cases", () => {
  const results = new Map([
    ["cola", ["coke", "milka", "rucola"]],
    ["chocolade", ["milka"]],
    ["chocolate", []],
    ["ei", ["rucola"]],
  ]);
  const r = score(golden, snapshot, results);
  assert.equal(r.totals.results, 5);
  assert.equal(r.totals.wrong, 3);
  assert.equal(r.totals.relevant, 4);
  assert.equal(r.totals.missed, 2);
  assert.equal(r.totals.queriesWithWrong, 2);
  assert.equal(r.totals.queriesEmptyButRelevant, 1);
  assert.equal(r.byKind.english.recall, 0);
  assert.equal(r.reported.queries, 1);
  assert.equal(r.reported.wrong, 2);
});

test("score fails loudly on a missing result or a relevant id outside the snapshot", () => {
  assert.throws(() => score(golden, snapshot, new Map([["cola", []]])), /no results for query/);
  const bad = { ...golden, queries: [{ q: "cola", kind: "type" as const, relevant: ["gone"] }] };
  assert.throws(() => score(bad, snapshot, new Map([["cola", []]])), /not in the snapshot/);
});

test("formatReport lists wrong and missed products by name", () => {
  const results = new Map([
    ["cola", ["coke", "milka"]],
    ["chocolade", ["milka"]],
    ["chocolate", ["milka"]],
    ["ei", []],
  ]);
  const md = formatReport(score(golden, snapshot, results), snapshot, { system: "test" });
  assert.match(md, /# Search eval: test/);
  assert.match(md, /\| cola \(reported\) \| type \| 2 \| 1 \| 2 \| 1 \| 50% \| 50% \|/);
  assert.match(md, /Wrong \(1\):\n- Milka chocoladereep \[SNACKS_SNOEP\]/);
  // The brand is added only when the name doesn't already say it.
  assert.match(md, /Missed \(1\):\n- Pepsi Max \[SODA\]/);
});

test("the committed golden set is consistent with the committed snapshot", () => {
  const dir = path.join(__dirname);
  const g: GoldenQueries = JSON.parse(readFileSync(path.join(dir, "golden-queries.json"), "utf8"));
  const s: Snapshot = JSON.parse(readFileSync(path.join(dir, "snapshot.json"), "utf8"));
  assert.equal(g.snapshot, s.takenAt);
  // score() validates every relevant id; feed it empty results for every query.
  const r = score(g, s, new Map(g.queries.map((q) => [q.q, []])));
  assert.equal(r.totals.results, 0);
  assert.ok(g.queries.length >= 50, "about 60 queries expected");
});
