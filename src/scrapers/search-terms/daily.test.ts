// The daily search-terms step (SEARCH_DAILY_PLAN.md): the API call with a stubbed
// client, the products picked, and the cost lines. No API key or database needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { pickPending } from "./input";
import {
  API_BATCH_SIZE,
  costOf,
  DEFAULT_MODEL,
  HAIKU_MODEL,
  inputHash,
  prompt,
  roughCost,
  SONNET_MODEL,
  termsWithApi,
  type CreateMessage,
  type SearchTermsInput,
} from "./terms";

const input = (id: string, over: Partial<SearchTermsInput> = {}): SearchTermsInput => ({
  id,
  name: `Product ${id}`,
  brand: null,
  description: null,
  labels: ["Frisdrank"],
  ...over,
});

const reply = (results: unknown[], usage: Partial<Anthropic.Usage> = {}): Anthropic.Message =>
  ({
    content: [{ type: "tool_use", id: "t", name: "record_search_terms", input: { results } }],
    stop_reason: "tool_use",
    usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0, ...usage },
  }) as unknown as Anthropic.Message;

/** Echo a valid result for every product in the request. */
const echo: CreateMessage = async (params) => {
  const text = params.messages[0].content as string;
  const ids = [...text.matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]);
  return reply(ids.map((id) => ({ id, terms: ["Cola", "frisdrank"] })));
};

test("termsWithApi uses Sonnet 5.5 unless told otherwise", async () => {
  const seen: Anthropic.MessageCreateParamsNonStreaming[] = [];
  await termsWithApi([input("a")], { create: async (p) => (seen.push(p), echo(p)) });
  assert.equal(DEFAULT_MODEL, SONNET_MODEL);
  assert.equal(seen[0].model, SONNET_MODEL);
});

test("termsWithApi: Haiku 5.5, thinking off, a forced tool call and the prompt cached", async () => {
  const seen: Anthropic.MessageCreateParamsNonStreaming[] = [];
  await termsWithApi([input("a")], { model: HAIKU_MODEL, create: async (p) => (seen.push(p), echo(p)) });
  const p = seen[0];
  assert.equal(p.model, HAIKU_MODEL);
  assert.deepEqual(p.thinking, { type: "disabled" });
  assert.deepEqual(p.tool_choice, { type: "tool", name: "record_search_terms" });
  assert.equal((p.tools![0] as { strict?: boolean }).strict, true);
  const system = p.system as Anthropic.TextBlockParam[];
  assert.equal(system[0].text, prompt());
  assert.deepEqual(system[0].cache_control, { type: "ephemeral" });
  assert.match(p.messages[0].content as string, /"id":"a"/);
});

test("termsWithApi: Sonnet 5.5 gets auto + between_tools, and is asked twice if it answers in text", async () => {
  const seen: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const text = { content: [{ type: "text", text: "…" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } } as unknown as Anthropic.Message;
  const run = await termsWithApi([input("a")], {
    model: SONNET_MODEL,
    create: async (p) => (seen.push(p), seen.length === 1 ? text : echo(p)),
  });
  assert.equal(run.results.size, 1);
  assert.equal(run.requests, 2);
  assert.equal(seen[0].model, SONNET_MODEL);
  assert.deepEqual(seen[0].thinking, { type: "between_tools" });
  assert.deepEqual(seen[0].tool_choice, { type: "auto" });
  assert.match(seen[0].messages[0].content as string, /called once with all of them/);
  await assert.rejects(termsWithApi([input("a")], { model: "claude-x", create: echo }), /Unsupported/);
  // Sonnet's prices: $2 in, $10 out per million tokens.
  assert.equal(costOf({ inputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1e6 }, SONNET_MODEL), 12);
});

test("termsWithApi sends API_BATCH_SIZE products per request and sums the usage", async () => {
  const inputs = Array.from({ length: API_BATCH_SIZE * 2 + 20 }, (_, i) => input(`p${i}`));
  const sizes: number[] = [];
  const run = await termsWithApi(inputs, {
    create: async (p) => {
      sizes.push(((p.messages[0].content as string).match(/"id":/g) ?? []).length);
      return echo(p);
    },
  });
  assert.deepEqual(sizes, [API_BATCH_SIZE, API_BATCH_SIZE, 20]);
  assert.equal(run.requests, 3);
  assert.equal(run.results.size, inputs.length);
  assert.deepEqual(run.results.get("p0"), { id: "p0", terms: ["cola", "frisdrank"] }); // normalised
  assert.deepEqual(run.usage, { inputTokens: 300, outputTokens: 150, cacheReadTokens: 9000, cacheWriteTokens: 0 });
});

test("termsWithApi: a failed request fails only its own batch", async () => {
  const inputs = Array.from({ length: API_BATCH_SIZE + 5 }, (_, i) => input(`p${i}`));
  let call = 0;
  const run = await termsWithApi(inputs, {
    create: async (p) => {
      if (++call === 1) throw new Error("overloaded");
      return echo(p);
    },
  });
  assert.equal(run.results.size, 5);
  assert.equal(run.failed.length, API_BATCH_SIZE);
  assert.match(run.failed[0].error, /request failed: overloaded/);
});

test("termsWithApi reports missing, invalid and too-long results, and a reply without the tool call", async () => {
  const inputs = [input("a"), input("b"), input("c"), input("d")];
  const run = await termsWithApi(inputs, {
    create: async () =>
      reply([
        { id: "a", terms: ["cola"] },
        { id: "b", terms: [] }, // no terms
        { id: "c", terms: Array.from({ length: 25 }, (_, i) => `term${i}`) }, // too many
        { id: "zz", terms: ["extra"] }, // not asked for: ignored
      ]),
  });
  assert.deepEqual([...run.results.keys()], ["a"]);
  assert.deepEqual(
    run.failed.map((f) => f.id),
    ["b", "c", "d"],
  );
  assert.equal(run.failed.find((f) => f.id === "d")!.error, "missing from the reply");

  const text = await termsWithApi([input("a")], {
    create: async () => ({ content: [{ type: "text", text: "sorry" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }) as unknown as Anthropic.Message,
  });
  assert.match(text.failed[0].error, /no results array \(stop_reason end_turn\)/);
});

test("pickPending: products without terms, and those whose input changed, in order", () => {
  const same = input("same");
  const label = input("label");
  const rows = [
    { input: input("new1"), cachedHash: null },
    { input: same, cachedHash: inputHash(same) },
    { input: { ...label, labels: ["Frisdrank", "Cola"] }, cachedHash: inputHash(label) }, // a store added a label
    { input: input("new2"), cachedHash: null },
  ];
  const r = pickPending(rows);
  assert.deepEqual(
    r.todo.map((i) => i.id),
    ["new1", "label", "new2"],
  );
  assert.equal(r.missing, 2);
  assert.equal(r.changed, 1);
});

test("costOf uses each model's prices, cache reads at 0.1× and writes at 1.25×", () => {
  const million = { inputTokens: 1e6, cacheReadTokens: 1e6, cacheWriteTokens: 1e6, outputTokens: 1e6 };
  // Haiku, 1M of each: $0.10 + $0.01 + $0.125 + $0.50
  assert.equal(costOf(million, HAIKU_MODEL).toFixed(3), "0.735");
  // Sonnet (the default), 1M of each: $2 + $0.20 + $2.50 + $10
  assert.equal(costOf(million).toFixed(2), "14.70");
  assert.throws(() => costOf(million, "claude-x"), /No prices/);
  assert.equal(roughCost(0), 0);
  // A normal day, about 100 new products, with Sonnet: about a dime.
  assert.ok(roughCost(100) > 0.03 && roughCost(100) < 0.15);
  // A full run of 400 stays well under a dollar.
  assert.ok(roughCost(400) < 0.5);
});
