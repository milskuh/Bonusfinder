// Tests for the translation output check (no API calls).
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { BATCH_SIZE, checkTranslation, translateCost, translateInBatches, type CreateMessage, type EnglishName } from "./translate";

/** A reply with the given text and 100 tokens in, 50 out. */
const reply = (text: string): Anthropic.Message =>
  ({ content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 50 } }) as unknown as Anthropic.Message;

/** Translate every title in the request as "English <title>". */
const echo: CreateMessage = async (p) => {
  const names = JSON.parse((p.messages[0].content as string).split("\n\n")[1]) as string[];
  return reply(JSON.stringify({ translations: names.map((n) => ({ brand: null, nameEn: `English ${n}` })) }));
};

const names = (n: number) => Array.from({ length: n }, (_, i) => `Product ${i}`);

test("translateInBatches: each batch is handed over as soon as it arrives, with usage and requests counted", async () => {
  const saved: { start: number; size: number; at: number }[] = [];
  let calls = 0;
  const run = await translateInBatches(names(BATCH_SIZE * 2 + 5), {
    create: async (p) => (calls++, echo(p)),
    onBatch: async (start, results) => void saved.push({ start, size: results.length, at: calls }),
  });
  // Saved after each request, not after the last one.
  assert.deepEqual(saved, [
    { start: 0, size: BATCH_SIZE, at: 1 },
    { start: BATCH_SIZE, size: BATCH_SIZE, at: 2 },
    { start: BATCH_SIZE * 2, size: 5, at: 3 },
  ]);
  assert.deepEqual(run, { usage: { inputTokens: 300, outputTokens: 150 }, requests: 3, failed: 0 });
});

test("translateInBatches: a failed request skips only its own batch, and a bad reply's tokens still count", async () => {
  const saved: number[] = [];
  const errors: string[] = [];
  let call = 0;
  const run = await translateInBatches(names(BATCH_SIZE * 3), {
    create: async (p) => (++call === 2 ? reply("not json") : echo(p)),
    onBatch: async (start, results: (EnglishName | null)[]) => void saved.push(start, results.length),
    onError: (start, size) => void errors.push(`${start}+${size}`),
  });
  assert.deepEqual(saved, [0, BATCH_SIZE, BATCH_SIZE * 2, BATCH_SIZE]);
  assert.deepEqual(errors, [`${BATCH_SIZE}+${BATCH_SIZE}`]);
  assert.equal(run.failed, BATCH_SIZE);
  assert.equal(run.requests, 3);
  assert.deepEqual(run.usage, { inputTokens: 300, outputTokens: 150 }); // the bad reply was paid for too
});

test("translateInBatches: an error while saving stops the run, so nothing more is spent", async () => {
  let calls = 0;
  await assert.rejects(
    translateInBatches(names(BATCH_SIZE * 3), {
      create: async (p) => (calls++, echo(p)),
      onBatch: async () => {
        throw new Error("database down");
      },
    }),
    /database down/,
  );
  assert.equal(calls, 1);
});

test("translateCost: Sonnet 5.5's prices, $2 in and $10 out per million tokens", () => {
  assert.equal(translateCost({ inputTokens: 1e6, outputTokens: 1e6 }), 12);
});

test("checkTranslation: a brand copied from the Dutch name is kept, the product capitalised", () => {
  assert.deepEqual(checkTranslation("Soupy verse soep", { brand: "Soupy", nameEn: "fresh soup" }), {
    ok: true, value: { brand: "Soupy", nameEn: "Fresh soup" },
  });
  assert.deepEqual(checkTranslation("Alle AH Uit Eigen Keuken maaltijden", { brand: "AH Uit Eigen Keuken", nameEn: "All meals" }), {
    ok: true, value: { brand: "AH Uit Eigen Keuken", nameEn: "All meals" },
  });
});

test("checkTranslation: no brand part → null brand; whitespace squashed", () => {
  assert.deepEqual(checkTranslation("Pompoenpitbroodje", { brand: null, nameEn: "  Pumpkin  seed roll " }), {
    ok: true, value: { brand: null, nameEn: "Pumpkin seed roll" },
  });
  assert.deepEqual(checkTranslation("Pompoenpitbroodje", { brand: "", nameEn: "Pumpkin seed roll" }), {
    ok: true, value: { brand: null, nameEn: "Pumpkin seed roll" },
  });
});

test("checkTranslation: a translated or invented brand, or an empty product, is rejected", () => {
  assert.equal(checkTranslation("Alle AH Uit Eigen Keuken maaltijden", { brand: "AH From Our Own Kitchen", nameEn: "All meals" }).ok, false);
  assert.equal(checkTranslation("Soupy verse soep", { brand: "Soupy", nameEn: " " }).ok, false);
  assert.equal(checkTranslation("Soupy verse soep", { brand: 3, nameEn: "Soup" }).ok, false);
  assert.equal(checkTranslation("Soupy verse soep", null).ok, false);
});
