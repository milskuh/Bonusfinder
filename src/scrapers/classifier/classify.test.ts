// Tests for the classifier plumbing and the decision with a classifier result.
// No API key and no network: the API is a stub. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { Category, CategorySource } from "@prisma/client";
import { decideWithClassifier } from "../decide";
import { checkBatches, writeBatches } from "./batches";
import {
  API_BATCH_SIZE,
  checkResult,
  classifyWithApi,
  definitions,
  HAIKU_MODEL,
  inputFor,
  inputHash,
  SONNET_MODEL,
  type Classification,
  type ClassifierInput,
  type CreateMessage,
} from "./classify";

const input = (over: Partial<ClassifierInput> = {}): ClassifierInput => ({
  id: "p1",
  name: "Pastasalade",
  brand: null,
  stores: ["dirk"],
  labels: ["Maaltijden, salades & tapas"],
  description: null,
  allowed: [Category.MAALTIJDEN, Category.HOUDBAAR, Category.KAAS],
  ...over,
});

const result = (over: Partial<Classification> = {}): Classification => ({
  id: "p1",
  category: Category.MAALTIJDEN,
  isFood: true,
  confidence: "high",
  outsideAllowed: null,
  reason: "A chilled pasta salad.",
  ...over,
});

// --- definitions.md -------------------------------------------------------------

test("definitions.md lists every category key exactly once in its table", () => {
  const rows = definitions().split("\n").filter((l) => /^\| [A-Z_]+ \|/.test(l));
  const keys = rows.map((l) => l.split("|")[1].trim());
  assert.deepEqual([...keys].sort(), [...Object.values(Category)].sort());
});

// --- checkResult ----------------------------------------------------------------

test("checkResult accepts a valid result and rejects a category outside the allowed set", () => {
  assert.ok(checkResult(input(), result()).ok);
  const bad = checkResult(input(), result({ category: Category.VLEES }));
  assert.ok(!bad.ok && /allowed set/.test(bad.error));
  assert.ok(!checkResult(input(), { ...result(), confidence: "sure" }).ok);
  assert.ok(!checkResult(input(), result({ id: "other" })).ok);
  // No allowed set: any category goes.
  assert.ok(checkResult(input({ allowed: null }), result({ category: Category.VLEES })).ok);
});

test("checkResult drops an outsideAllowed that is actually allowed", () => {
  const r = checkResult(input(), result({ outsideAllowed: Category.KAAS }));
  assert.ok(r.ok && r.value.outsideAllowed === null);
  const r2 = checkResult(input(), result({ category: Category.KAAS, outsideAllowed: Category.VLEES }));
  assert.ok(r2.ok && r2.value.outsideAllowed === Category.VLEES);
});

// --- inputHash ------------------------------------------------------------------

test("inputHash ignores the id and label order, but changes with the evidence", () => {
  const a = input({ labels: ["x", "y"] });
  assert.equal(inputHash(a), inputHash({ ...a, id: "other", labels: ["y", "x"] }));
  assert.notEqual(inputHash(a), inputHash({ ...a, description: "Bak 400 gram" }));
  assert.notEqual(inputHash(a), inputHash({ ...a, allowed: null }));
});

test("inputFor takes the allowed set from the store's label map", () => {
  const i = inputFor("x", { store: "ah", name: "Kaas", brand: null, description: null, storeCategory: "Kaas" });
  assert.deepEqual(i.allowed, [Category.KAAS]);
  assert.equal(inputFor("x", { store: "jumbo", name: "Kaas", brand: null, description: null, storeCategory: null }).allowed, null);
});

// --- classifyWithApi (stubbed) --------------------------------------------------

const reply = (results: unknown[]): Anthropic.Message =>
  ({
    content: [{ type: "tool_use", id: "t", name: "record_classifications", input: { results } }],
    stop_reason: "tool_use",
    usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 80 },
  }) as unknown as Anthropic.Message;

test("classifyWithApi keeps valid results and reports missing and invalid ones", async () => {
  const inputs = [input({ id: "a" }), input({ id: "b" }), input({ id: "c" })];
  const create: CreateMessage = async () =>
    reply([result({ id: "a" }), result({ id: "b", category: Category.VLEES }) /* c missing */]);
  const run = await classifyWithApi(inputs, { create });
  assert.deepEqual([...run.results.keys()], ["a"]);
  assert.deepEqual(run.failed.map((f) => f.id).sort(), ["b", "c"]);
  assert.equal(run.usage.cacheReadTokens, 80);
});

test("classifyWithApi: a failed request fails only its own batch", async () => {
  const inputs = Array.from({ length: API_BATCH_SIZE + 2 }, (_, n) => input({ id: `p${n}` }));
  let call = 0;
  const create: CreateMessage = async (params) => {
    call++;
    if (call === 1) throw new Error("overloaded");
    const text = (params.messages[0].content as string).split("\n").slice(2);
    return reply(text.map((l) => result({ id: JSON.parse(l).id })));
  };
  const run = await classifyWithApi(inputs, { create });
  assert.equal(run.failed.length, API_BATCH_SIZE);
  assert.equal(run.results.size, 2);
});

test("classifyWithApi: Haiku gets a forced tool call; Sonnet 5.5 gets auto + between_tools, asked twice", async () => {
  const seen: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const haiku = await classifyWithApi([input({ id: "a" })], {
    model: HAIKU_MODEL,
    create: async (p) => (seen.push(p), reply([result({ id: "a" })])),
  });
  assert.equal(haiku.results.size, 1);
  assert.deepEqual(seen[0].tool_choice, { type: "tool", name: "record_classifications" });
  assert.deepEqual(seen[0].thinking, { type: "disabled" });

  seen.length = 0;
  let call = 0;
  const textOnly = { content: [{ type: "text", text: "Sure." }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } } as unknown as Anthropic.Message;
  const sonnet = await classifyWithApi([input({ id: "a" })], {
    model: SONNET_MODEL,
    create: async (p) => (seen.push(p), ++call === 1 ? textOnly : reply([result({ id: "a" })])),
  });
  assert.equal(sonnet.results.size, 1);
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0].tool_choice, { type: "auto" });
  assert.deepEqual(seen[0].thinking, { type: "between_tools" });
  assert.match(seen[0].messages[0].content as string, /calling the record_classifications tool/);
});

test("classifyWithApi rejects a model it has no settings for", async () => {
  await assert.rejects(classifyWithApi([input({ id: "a" })], { model: "claude-opus-5-5", create: async () => reply([]) }), /Unsupported classifier model/);
});

// --- decideWithClassifier (§4.4, D3) --------------------------------------------

const dirkMeals = { store: "dirk", name: "Pastasalade", storeCategory: "Maaltijden, salades & tapas" };

test("without a classifier result the keyword decision stands (rule, retried next run)", () => {
  const d = decideWithClassifier(dirkMeals, null);
  assert.equal(d.categorySource, CategorySource.rule);
});

test("in a mixed aisle the classifier decides; low confidence goes to Overig", () => {
  const d = decideWithClassifier(dirkMeals, result({ category: Category.HOUDBAAR }));
  assert.equal(d.category, Category.HOUDBAAR);
  assert.equal(d.categorySource, CategorySource.llm);
  assert.equal(d.confidence, "high");
  assert.equal(decideWithClassifier(dirkMeals, result({ confidence: "low" })).category, Category.OVERIG);
  // "Not food" in a food category is inconsistent → Overig.
  assert.equal(decideWithClassifier(dirkMeals, result({ isFood: false })).category, Category.OVERIG);
});

test("nothing in the set fits: a sure classifier's own choice wins, flagged for review", () => {
  const sure = decideWithClassifier(dirkMeals, result({ category: Category.KAAS, outsideAllowed: Category.VLEES }));
  assert.equal(sure.category, Category.VLEES);
  assert.ok(sure.conflict);
  const unsure = decideWithClassifier(dirkMeals, result({ category: Category.KAAS, outsideAllowed: Category.VLEES, confidence: "medium" }));
  assert.equal(unsure.category, Category.KAAS);
  assert.ok(unsure.conflict);
});

test("D3: a single-category label wins, except a sure 'not food' under a food label", () => {
  const lidlCatFood = { store: "lidl", name: "Wortels", storeCategory: "Werelden van nood/Eten en dichtbij voedsel/Dierbenodigdheden/Kattenvoer" };
  // Carrots under cat food: the store's (non-food) label stays, flagged.
  const kept = decideWithClassifier(lidlCatFood, result({ category: Category.HUISDIER, outsideAllowed: Category.GROENTE }));
  assert.equal(kept.category, Category.HUISDIER);
  assert.equal(kept.categorySource, CategorySource.source);
  assert.ok(kept.conflict);
  // A potted plant under frozen food: sure it's not food → Overig.
  const lidlIce = { store: "lidl", name: "Cipres in pot", storeCategory: "Werelden van nood/Eten en dichtbij voedsel/Diepvriesvoeding (Diepvriesvoeding)/IJs" };
  const plant = decideWithClassifier(lidlIce, result({ category: Category.DIEPVRIES, isFood: false, outsideAllowed: Category.OVERIG }));
  assert.equal(plant.category, Category.OVERIG);
  assert.ok(plant.conflict);
  // Medium confidence: the store still wins.
  const medium = decideWithClassifier(lidlIce, result({ category: Category.DIEPVRIES, isFood: false, confidence: "medium" }));
  assert.equal(medium.category, Category.DIEPVRIES);
  // Agreement: no conflict.
  assert.equal(decideWithClassifier(lidlIce, result({ category: Category.DIEPVRIES })).conflict, null);
});

// --- batch files (Max-plan route) -----------------------------------------------

test("checkBatches validates results and lists what needs a retry", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cls-"));
  try {
    const inputs = [input({ id: "a" }), input({ id: "b" }), input({ id: "c" }), input({ id: "d" })];
    assert.deepEqual(writeBatches(inputs, dir, 2), ["batch-001.jsonl", "batch-002.jsonl"]);
    const lines = [result({ id: "a" }), result({ id: "b", category: Category.VLEES }), result({ id: "zz" })];
    writeFileSync(path.join(dir, "results", "batch-001.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n"));
    // batch-002 has no result file yet.
    const check = checkBatches(dir);
    assert.deepEqual([...check.results.keys()], ["a"]);
    assert.deepEqual(check.retry.map((r) => r.id), ["b", "c", "d"]);
    assert.equal(check.perBatch[0].extra, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("combineAllowed: the intersection across stores, else the union as a conflict", async () => {
  const { combineAllowed } = await import("./backfill");
  assert.deepEqual(combineAllowed([]), { allowed: null, conflict: false });
  assert.deepEqual(combineAllowed([[Category.KAAS, Category.ZUIVEL], [Category.KAAS]]), { allowed: [Category.KAAS], conflict: false });
  assert.deepEqual(combineAllowed([[Category.FRUIT], [Category.GROENTE]]), { allowed: [Category.FRUIT, Category.GROENTE], conflict: true });
});

test("storedEvidence: labels from the offer, then the dump, then the subcategory; combined verdict", async () => {
  const { storedEvidence } = await import("./stored-evidence");
  const { labelVerdict } = await import("../taxonomy");
  const fruit = "Aardappels, groente en fruit > Fruit";
  const dump = new Map([["aldi|Appels", { store: "aldi", name: "Appels", brand: null, storeCategory: fruit, description: "Elstar" }]]);
  const ev = storedEvidence(
    { id: "p1", name: "Appels", brand: null, description: null, subcategory: null,
      offers: [{ storeCategory: null, supermarket: { slug: "aldi" } }, { storeCategory: null, supermarket: { slug: "jumbo" } }] },
    dump,
  );
  const v = labelVerdict("aldi", fruit);
  assert.equal(v.kind, "mapped");
  assert.deepEqual(ev.labelSources, ["dump", "none"]);
  assert.deepEqual(ev.input.stores, ["aldi", "jumbo"]);
  assert.equal(ev.input.description, "Elstar");
  assert.deepEqual(ev.input.allowed, v.kind === "mapped" ? [...v.allowed] : null);
  assert.equal(ev.verdict.kind, "mapped");
  assert.equal(ev.multiStoreConflict, false);

  const none = storedEvidence({ id: "p2", name: "X", brand: null, description: null, subcategory: "Kaas", offers: [{ storeCategory: null, supermarket: { slug: "jumbo" } }] }, new Map());
  assert.deepEqual(none.labelSources, ["none"]);
  assert.equal(none.verdict.kind, "none");
  assert.equal(none.input.allowed, null);
});
