// src/scrapers/search-terms/terms.ts
// Search terms per product (SEARCH_REDESIGN.md §4.1): one shared prompt
// (prompt.md), one validated list of terms per product, cached per product by
// inputHash. The Max-plan backfill writes results through batch files (batches.ts);
// the daily scrape calls Sonnet 5.5 through the API with the same prompt and checks
// (termsWithApi below, run by `npm run db:search-terms`; SEARCH_DAILY_PLAN.md).
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/** Bump when prompt.md changes meaning; every cached result is then redone. */
export const PROMPT_VERSION = "3";

const PROMPT_PATH = path.join(__dirname, "prompt.md");
let promptText: string | null = null;

/** The shared prompt: rules and worked examples. Line endings are normalised so a
 *  Windows checkout (CRLF) and the Linux scrape hash it the same. */
export function prompt(): string {
  return (promptText ??= readFileSync(PROMPT_PATH, "utf8").replace(/\r\n/g, "\n"));
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** PROMPT_VERSION plus a short hash of prompt.md, so an edit without a bump still invalidates the cache. */
export function promptVersion(): string {
  return `${PROMPT_VERSION}+${sha256(prompt()).slice(0, 8)}`;
}

/** What the model sees for one product (one JSON line in a batch). */
export interface SearchTermsInput {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  /** The stores' own category labels or paths. */
  labels: string[];
}

/** The cache key: the evidence and the prompt version. Order-insensitive for labels; the id is left out. */
export function inputHash(input: SearchTermsInput): string {
  return sha256(
    JSON.stringify({
      name: input.name,
      brand: input.brand,
      description: input.description,
      labels: [...input.labels].sort(),
      prompt: promptVersion(),
    }),
  );
}

export const inputLine = (i: SearchTermsInput) => JSON.stringify(i);

/** Limits on what is stored. The prompt asks for 4 to 14 terms; a few more are tolerated. */
export const MAX_TERMS = 20;
export const MAX_TERM_LENGTH = 40;

export const ResultSchema = z.object({
  id: z.string(),
  terms: z.array(z.string()).min(1),
});

export interface SearchTerms {
  id: string;
  terms: string[];
}

/** Lowercase, trim and squash spaces; drop empty and duplicate terms, keeping the first. */
export function normalizeTerms(terms: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of terms) {
    const n = t.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Validate one raw result against its input: schema, id, and the limits. */
export function checkResult(
  input: SearchTermsInput,
  raw: unknown,
): { ok: true; value: SearchTerms } | { ok: false; error: string } {
  const parsed = ResultSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  if (parsed.data.id !== input.id) return { ok: false, error: `id ${parsed.data.id} does not match ${input.id}` };
  const terms = normalizeTerms(parsed.data.terms);
  if (terms.length === 0) return { ok: false, error: "no terms" };
  if (terms.length > MAX_TERMS) return { ok: false, error: `${terms.length} terms, at most ${MAX_TERMS}` };
  const long = terms.find((t) => t.length > MAX_TERM_LENGTH);
  if (long) return { ok: false, error: `term longer than ${MAX_TERM_LENGTH} characters: "${long}"` };
  return { ok: true, value: { id: input.id, terms } };
}

// --- API route (rollout step 5) ----------------------------------------------

/** The model prompt v3 was written and scored for (SEARCH_PILOT_EVAL.md). */
export const HAIKU_MODEL = "claude-haiku-5-5";
export const SONNET_MODEL = "claude-sonnet-5-5";
/**
 * The model the daily run uses. The API check on the 1,516 golden products
 * (16 December 2026, SEARCH_DAILY_PLAN.md, B): Haiku 5.5 scored 82% precision /
 * 96% recall, below the owner's 90/90 bar; Sonnet 5.5 scored 90.3% / 97.7%.
 */
export const DEFAULT_MODEL = SONNET_MODEL;

/**
 * How each model is asked for the tool call, as in the classifier (classify.ts).
 * Haiku 5.5 accepts a forced tool call with thinking disabled. Sonnet 5.5 rejects
 * both with a 400: it gets `tool_choice: auto` plus the instruction in the
 * message, and thinking `between_tools`, its lowest setting.
 */
const MODEL_SETTINGS: Record<string, { forcedTool: boolean; thinking: { type: string } }> = {
  [HAIKU_MODEL]: { forcedTool: true, thinking: { type: "disabled" } },
  [SONNET_MODEL]: { forcedTool: false, thinking: { type: "between_tools" } },
};
export const SUPPORTED_MODELS = Object.keys(MODEL_SETTINGS);

/** Products per API request, as for the classifier. */
export const API_BATCH_SIZE = 50;

/** USD per million tokens: input, output, and cache reads (0.1×) and writes (1.25×). */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  [HAIKU_MODEL]: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  [SONNET_MODEL]: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
};

// `strict` isn't in SDK 0.68's types; the API accepts it (every object sets
// additionalProperties: false, as strict tool use requires). The limits on the
// number and length of terms are checked by checkResult, not the schema.
const TOOL = {
  name: "record_search_terms",
  description: "Record the search terms for every input product.",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      results: {
        type: "array",
        items: {
          type: "object",
          properties: { id: { type: "string" }, terms: { type: "array", items: { type: "string" } } },
          required: ["id", "terms"],
          additionalProperties: false,
        },
      },
    },
    required: ["results"],
    additionalProperties: false,
  },
} as Anthropic.Tool;

/** The one API method used, so tests can pass a stub. */
export type CreateMessage = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

export interface TermsUsage {
  /** Uncached input tokens (the API's input_tokens, which excludes cache reads and writes). */
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}

export interface TermsRun {
  results: Map<string, SearchTerms>;
  /** Inputs with no valid result, and why: the next run tries them again. */
  failed: { id: string; error: string }[];
  usage: TermsUsage;
  requests: number;
}

/** True when an API key is available. */
export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** What a run cost in USD at the model's prices. */
export function costOf(u: TermsUsage, model: string = DEFAULT_MODEL): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No prices for model "${model}"`);
  return (u.inputTokens * p.input + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite + u.outputTokens * p.output) / 1e6;
}

/**
 * The rough cost of sending `products` products, before a run: about 55 input and
 * 50 output tokens per product (measured on the 13 December batches), and the
 * ~3,000-token prompt written to the cache once and read by every later request.
 */
export function roughCost(products: number, model: string = DEFAULT_MODEL): number {
  const requests = Math.ceil(products / API_BATCH_SIZE);
  if (requests === 0) return 0;
  return costOf(
    { inputTokens: products * 55, outputTokens: products * 50, cacheWriteTokens: 3000, cacheReadTokens: (requests - 1) * 3000 },
    model,
  );
}

/**
 * Write search terms through the API, API_BATCH_SIZE products per request, the
 * prompt cached and a strict tool call, each model asked as MODEL_SETTINGS says
 * (DEFAULT_MODEL unless opts.model is given). A failed request fails
 * only its own batch, and every result goes through checkResult. Never throws for
 * model or network errors: those land in `failed`.
 */
export async function termsWithApi(
  inputs: readonly SearchTermsInput[],
  opts: { model?: string; create?: CreateMessage; onBatch?: (done: number, total: number) => void } = {},
): Promise<TermsRun> {
  const model = opts.model ?? DEFAULT_MODEL;
  const settings = MODEL_SETTINGS[model];
  if (!settings) throw new Error(`Unsupported search-terms model "${model}". Supported: ${SUPPORTED_MODELS.join(", ")}`);
  const create: CreateMessage = opts.create ?? ((p) => new Anthropic().messages.create(p));
  const run: TermsRun = {
    results: new Map(),
    failed: [],
    usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
    requests: 0,
  };

  for (let i = 0; i < inputs.length; i += API_BATCH_SIZE) {
    const batch = inputs.slice(i, i + API_BATCH_SIZE);
    const done = () => opts.onBatch?.(Math.min(i + API_BATCH_SIZE, inputs.length), inputs.length);
    let raw: unknown[] = [];
    try {
      // Without a forced tool call the model can answer in text instead: ask twice.
      for (let attempt = 1; ; attempt++) {
        run.requests++;
        const res = await create({
          model,
          max_tokens: 16000,
          // Writing terms doesn't need thinking (thinking tokens are billed as
          // output). The cast: SDK 0.68 doesn't know `between_tools`.
          thinking: settings.thinking as Anthropic.ThinkingConfigParam,
          // The prompt is the same for every request: cache it.
          system: [{ type: "text", text: prompt(), cache_control: { type: "ephemeral" } }],
          tools: [TOOL],
          tool_choice: settings.forcedTool ? { type: "tool", name: TOOL.name } : { type: "auto" },
          messages: [
            {
              role: "user",
              content:
                `Write the search terms for these ${batch.length} products. Record them with the ${TOOL.name} tool` +
                (settings.forcedTool ? "" : ", called once with all of them") +
                ", one entry in `results` per product, in the input order, instead of JSON lines.\n\n" +
                batch.map(inputLine).join("\n"),
            },
          ],
        });
        run.usage.inputTokens += res.usage.input_tokens;
        run.usage.outputTokens += res.usage.output_tokens;
        run.usage.cacheReadTokens += res.usage.cache_read_input_tokens ?? 0;
        run.usage.cacheWriteTokens += res.usage.cache_creation_input_tokens ?? 0;
        const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
        const results = (call?.input as { results?: unknown } | undefined)?.results;
        if (Array.isArray(results)) {
          raw = results;
          break;
        }
        if (settings.forcedTool || attempt >= 2) throw new Error(`no results array (stop_reason ${res.stop_reason})`);
      }
    } catch (err) {
      const error = `request failed: ${err instanceof Error ? err.message : String(err)}`;
      for (const input of batch) run.failed.push({ id: input.id, error });
      done();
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
    done();
  }
  return run;
}
