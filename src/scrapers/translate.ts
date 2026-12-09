// src/scrapers/translate.ts
// Translate Dutch product names to English with Claude. Used by the
// `db:translate` backfill (translate-run.ts). Isolated here so the API-key
// dependency stays out of the scraper/runtime hot path — the app works fully in
// Dutch (and in English for everything except product names) without a key.
//
// Each name comes back in two parts (translate-instructions.md): the brand or
// product line, copied untranslated from the Dutch name (Product.nameBrand), and
// the product in English (Product.nameEn). The site shows the brand first, in a
// softer color. The same instructions are used by the Max-plan backfill.
import { readFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";

// Sonnet 5.5 ($2 / $10 per MTok): plenty for short product titles, and a fraction
// of Opus. The daily run only sends products new in that day's offers.
const MODEL = "claude-sonnet-5-5";
const BATCH_SIZE = 60; // translate this many names per request.

const INSTRUCTIONS_PATH = path.join(__dirname, "translate-instructions.md");
let instructionsText: string | null = null;
/** The shared translation rules and examples. */
export function translateInstructions(): string {
  return (instructionsText ??= readFileSync(INSTRUCTIONS_PATH, "utf8"));
}

export interface EnglishName {
  /** The brand part, exactly as written in the Dutch name, or null. */
  brand: string | null;
  /** The product in English, without the brand, starting with a capital. */
  nameEn: string;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Check one translation against its Dutch name. The brand must occur in the Dutch
 * name (it's copied, not translated); the product must not be empty. The first
 * letter is capitalised here rather than rejected.
 */
export function checkTranslation(dutch: string, raw: unknown): { ok: true; value: EnglishName } | { ok: false; error: string } {
  const r = (raw ?? {}) as { brand?: unknown; nameEn?: unknown };
  if (typeof r.nameEn !== "string" || !squash(r.nameEn)) return { ok: false, error: "empty nameEn" };
  if (r.brand != null && typeof r.brand !== "string") return { ok: false, error: "brand is not a string" };
  const brand = typeof r.brand === "string" && squash(r.brand) ? squash(r.brand) : null;
  if (brand && !squash(dutch).toLowerCase().includes(brand.toLowerCase())) {
    return { ok: false, error: `brand "${brand}" is not in the Dutch name` };
  }
  const name = squash(r.nameEn);
  return { ok: true, value: { brand, nameEn: name.charAt(0).toUpperCase() + name.slice(1) } };
}

/** True when an API key is available; the caller can bail early with a clear message. */
export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** Pull the JSON object out of a model reply, tolerating stray prose or ``` fences. */
function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  return start !== -1 && end !== -1 ? body.slice(start, end + 1) : body;
}

async function translateBatch(client: Anthropic, names: string[]): Promise<(EnglishName | null)[]> {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system:
      translateInstructions() +
      '\n\n## Reply format\n\nReply with ONLY a JSON object {"translations": [{"brand": ... or null, "nameEn": "..."}, ...]}, ' +
      "one entry per title in the same order. No prose, no markdown fences.",
    messages: [
      {
        role: "user",
        content: `Translate these ${names.length} Dutch titles, in order:\n\n${JSON.stringify(names)}`,
      },
    ],
  });

  const text = res.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
  const parsed = JSON.parse(extractJson(text)) as { translations?: unknown };
  const out = parsed.translations;
  if (!Array.isArray(out) || out.length !== names.length) {
    throw new Error(`Translation returned ${Array.isArray(out) ? out.length : "?"} of ${names.length} items`);
  }
  // An invalid entry becomes null: that product stays untranslated and is retried next run.
  return out.map((r, i) => {
    const c = checkTranslation(names[i], r);
    return c.ok ? c.value : null;
  });
}

/**
 * Translate Dutch names to English, preserving order. Processes in batches.
 * `onProgress` reports how many are done so the CLI can show a counter.
 */
export async function translateToEnglish(
  names: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<(EnglishName | null)[]> {
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment.
  const result: (EnglishName | null)[] = [];
  for (let i = 0; i < names.length; i += BATCH_SIZE) {
    const batch = names.slice(i, i + BATCH_SIZE);
    result.push(...(await translateBatch(client, batch)));
    onProgress?.(Math.min(i + BATCH_SIZE, names.length), names.length);
  }
  return result;
}
