// src/scrapers/classifier/classify.ts
// The product classifier (CATEGORIZATION_REDESIGN.md §4.3): one shared prompt
// (definitions.md), one validated result per product, cached per product by
// inputHash. The API route (Haiku 5.5) lives here; the Max-plan backfill writes
// the same result shape from Claude Code subagents (batches.ts).
//
// The installed SDK (0.68) has no structured-output mode, so the API call forces a
// single tool call whose input_schema is the result shape, and every result is
// validated again here (zod + the allowed set). Anything that fails is reported
// back to the caller, which falls back to the keyword rules for those products.
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Category } from "@prisma/client";
import { z } from "zod";
import { labelVerdict, TAXONOMY_VERSION } from "../taxonomy";

/** Bump when definitions.md changes meaning; every cached result is then redone. */
export const PROMPT_VERSION = "1";
export const HAIKU_MODEL = "claude-haiku-5-5";
/** Products per API request (§4.3: ~50, like translate.ts). */
export const API_BATCH_SIZE = 50;

const DEFINITIONS_PATH = path.join(__dirname, "definitions.md");
let definitionsText: string | null = null;

/** The shared prompt: category definitions, output rules and worked examples. */
export function definitions(): string {
  return (definitionsText ??= readFileSync(DEFINITIONS_PATH, "utf8"));
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * The version stored with each result: the manual PROMPT_VERSION plus a short hash
 * of definitions.md, so an edit without a bump still invalidates the cache.
 */
export function promptVersion(): string {
  return `${PROMPT_VERSION}+${sha256(definitions()).slice(0, 8)}`;
}

/** What the classifier sees for one product (one JSON line in a batch). */
export interface ClassifierInput {
  id: string;
  name: string;
  brand: string | null;
  stores: string[];
  labels: string[];
  description: string | null;
  /** The categories the store labels allow; null = every category. */
  allowed: Category[] | null;
}

const CATEGORY_KEYS = Object.values(Category) as [Category, ...Category[]];
export const CONFIDENCES = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const ResultSchema = z.object({
  id: z.string(),
  category: z.enum(CATEGORY_KEYS),
  isFood: z.boolean(),
  confidence: z.enum(CONFIDENCES),
  outsideAllowed: z.enum(CATEGORY_KEYS).nullable(),
  reason: z.string().min(1).max(400),
});
export type Classification = z.infer<typeof ResultSchema>;

/**
 * Validate one raw result against its input: the schema, the id, and the allowed
 * set. An `outsideAllowed` that is in fact allowed (or given with no set) is
 * dropped rather than rejected: the category answer is still usable.
 */
export function checkResult(
  input: ClassifierInput,
  raw: unknown,
): { ok: true; value: Classification } | { ok: false; error: string } {
  const parsed = ResultSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const r = parsed.data;
  if (r.id !== input.id) return { ok: false, error: `id ${r.id} does not match ${input.id}` };
  if (input.allowed && !input.allowed.includes(r.category)) {
    return { ok: false, error: `${r.category} is not in the allowed set ${input.allowed.join(",")}` };
  }
  const outside = input.allowed && r.outsideAllowed && !input.allowed.includes(r.outsideAllowed) ? r.outsideAllowed : null;
  return { ok: true, value: { ...r, outsideAllowed: outside } };
}

/**
 * The cache key for one product: its evidence plus the taxonomy and prompt
 * versions. Order-insensitive for stores and labels; the id is left out.
 */
export function inputHash(input: ClassifierInput): string {
  return sha256(
    JSON.stringify({
      name: input.name,
      brand: input.brand,
      stores: [...input.stores].sort(),
      labels: [...input.labels].sort(),
      description: input.description,
      allowed: input.allowed ? [...input.allowed].sort() : null,
      taxonomy: TAXONOMY_VERSION,
      prompt: promptVersion(),
    }),
  );
}

/** One input as the JSON line both the API and the backfill subagents read. */
export const inputLine = (i: ClassifierInput) => JSON.stringify(i);

// --- API route ----------------------------------------------------------------

const RESULT_JSON_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string" },
    category: { type: "string", enum: CATEGORY_KEYS },
    isFood: { type: "boolean" },
    confidence: { type: "string", enum: CONFIDENCES },
    outsideAllowed: { anyOf: [{ type: "string", enum: CATEGORY_KEYS }, { type: "null" }] },
    reason: { type: "string" },
  },
  required: ["id", "category", "isFood", "confidence", "outsideAllowed", "reason"],
} as const;

const TOOL: Anthropic.Tool = {
  name: "record_classifications",
  description: "Record one classification result for every input product.",
  input_schema: {
    type: "object",
    properties: { results: { type: "array", items: RESULT_JSON_SCHEMA } },
    required: ["results"],
  },
};

/** The one API method used, so tests can pass a stub. */
export type CreateMessage = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

export interface ApiRun {
  results: Map<string, Classification>;
  /** Inputs with no valid result, and why: they fall back to the keyword rules. */
  failed: { id: string; error: string }[];
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
}

/** True when an API key is available (the caller falls back to keywords without one). */
export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/**
 * Classify products through the API, API_BATCH_SIZE per request. A failed request
 * fails only its own batch. Never throws for model or network errors: those land
 * in `failed`.
 */
export async function classifyWithApi(
  inputs: ClassifierInput[],
  opts: { model?: string; create?: CreateMessage; onBatch?: (done: number, total: number) => void } = {},
): Promise<ApiRun> {
  const model = opts.model ?? HAIKU_MODEL;
  const create: CreateMessage = opts.create ?? ((p) => new Anthropic().messages.create(p));
  const run: ApiRun = { results: new Map(), failed: [], usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 } };

  for (let i = 0; i < inputs.length; i += API_BATCH_SIZE) {
    const batch = inputs.slice(i, i + API_BATCH_SIZE);
    let raw: unknown[] = [];
    try {
      const res = await create({
        model,
        max_tokens: 16000,
        // Haiku 5.5 thinks by default. A forced tool call needs thinking off, and
        // classification doesn't need it (thinking tokens are billed as output).
        // Allowed at Haiku 5.5's default effort (medium). The Sonnet 5.5 fallback
        // would need `tool_choice: auto` + strict instead: it rejects forced tools.
        thinking: { type: "disabled" },
        // The definitions are the same for every request: cache them.
        system: [{ type: "text", text: definitions(), cache_control: { type: "ephemeral" } }],
        tools: [TOOL],
        tool_choice: { type: "tool", name: TOOL.name },
        messages: [
          {
            role: "user",
            content:
              `Classify these ${batch.length} products. Return exactly one result per id.\n\n` +
              batch.map(inputLine).join("\n"),
          },
        ],
      });
      run.usage.inputTokens += res.usage.input_tokens;
      run.usage.outputTokens += res.usage.output_tokens;
      run.usage.cacheReadTokens += res.usage.cache_read_input_tokens ?? 0;
      const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      const results = (call?.input as { results?: unknown } | undefined)?.results;
      if (!Array.isArray(results)) throw new Error(`no results array (stop_reason ${res.stop_reason})`);
      raw = results;
    } catch (err) {
      const error = `request failed: ${err instanceof Error ? err.message : String(err)}`;
      for (const input of batch) run.failed.push({ id: input.id, error });
      opts.onBatch?.(Math.min(i + API_BATCH_SIZE, inputs.length), inputs.length);
      continue;
    }

    const byId = new Map<string, unknown>();
    for (const r of raw) {
      const id = (r as { id?: unknown })?.id;
      if (typeof id === "string" && !byId.has(id)) byId.set(id, r);
    }
    for (const input of batch) {
      const r = byId.get(input.id);
      if (r === undefined) {
        run.failed.push({ id: input.id, error: "missing from the reply" });
        continue;
      }
      const checked = checkResult(input, r);
      if (checked.ok) run.results.set(input.id, checked.value);
      else run.failed.push({ id: input.id, error: checked.error });
    }
    opts.onBatch?.(Math.min(i + API_BATCH_SIZE, inputs.length), inputs.length);
  }
  return run;
}

/** The classifier input for a product seen at one store (multi-store merging is the backfill's job). */
export function inputFor(
  id: string,
  e: { store: string; name: string; brand: string | null; description: string | null; storeCategory: string | null },
): ClassifierInput {
  const v = labelVerdict(e.store, e.storeCategory);
  return {
    id,
    name: e.name,
    brand: e.brand,
    stores: [e.store],
    labels: e.storeCategory ? [e.storeCategory] : [],
    description: e.description,
    allowed: v.kind === "mapped" ? [...v.allowed] : null,
  };
}
