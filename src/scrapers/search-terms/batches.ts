// src/scrapers/search-terms/batches.ts
// Batch files for the Claude Code (Max plan) route, as for the classifier
// (CATEGORIZATION_REDESIGN.md §4.8): inputs go to <dir>/batches/batch-NNN.jsonl,
// one subagent per batch writes <dir>/results/batch-NNN.jsonl, and every result
// is read back and validated here. The coordinating chat only sees the summary.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkResult, inputLine, type SearchTerms, type SearchTermsInput } from "./terms";

export const batchName = (n: number) => `batch-${String(n).padStart(3, "0")}.jsonl`;

/** Write inputs to `<dir>/batches/`, `size` per file. Returns the file names. */
export function writeBatches(inputs: readonly SearchTermsInput[], dir: string, size: number): string[] {
  const out = path.join(dir, "batches");
  mkdirSync(out, { recursive: true });
  mkdirSync(path.join(dir, "results"), { recursive: true });
  const names: string[] = [];
  for (let i = 0; i < inputs.length; i += size) {
    const name = batchName(names.length + 1);
    writeFileSync(path.join(out, name), inputs.slice(i, i + size).map(inputLine).join("\n") + "\n");
    names.push(name);
  }
  return names;
}

function readJsonl(file: string): unknown[] {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l, n) => {
      try {
        return JSON.parse(l);
      } catch {
        return { __unparsable: `line ${n + 1}` };
      }
    });
}

export interface BatchCheck {
  results: Map<string, SearchTerms>;
  perBatch: { batch: string; inputs: number; valid: number; missing: number; invalid: number; extra: number }[];
  /** Inputs without exactly one valid result: the retry list. */
  retry: { id: string; batch: string; error: string }[];
}

/** Read every batch under `dir` with its result file and validate the results. */
export function checkBatches(dir: string): BatchCheck {
  const check: BatchCheck = { results: new Map(), perBatch: [], retry: [] };
  const batchDir = path.join(dir, "batches");
  for (const batch of readdirSync(batchDir).filter((f) => f.endsWith(".jsonl")).sort()) {
    const inputs = readJsonl(path.join(batchDir, batch)) as SearchTermsInput[];
    const resultFile = path.join(dir, "results", batch);
    const raw = existsSync(resultFile) ? readJsonl(resultFile) : [];
    const byId = new Map<string, unknown[]>();
    for (const r of raw) {
      const id = (r as { id?: unknown })?.id;
      const key = typeof id === "string" ? id : "";
      byId.set(key, [...(byId.get(key) ?? []), r]);
    }
    const ids = new Set(inputs.map((i) => i.id));
    const row = { batch, inputs: inputs.length, valid: 0, missing: 0, invalid: 0, extra: [...byId.keys()].filter((k) => !ids.has(k)).length };
    for (const input of inputs) {
      const got = byId.get(input.id) ?? [];
      if (got.length === 0) {
        row.missing++;
        check.retry.push({ id: input.id, batch, error: "missing" });
        continue;
      }
      if (got.length > 1) {
        row.invalid++;
        check.retry.push({ id: input.id, batch, error: `${got.length} results` });
        continue;
      }
      const r = checkResult(input, got[0]);
      if (r.ok) {
        row.valid++;
        check.results.set(input.id, r.value);
      } else {
        row.invalid++;
        check.retry.push({ id: input.id, batch, error: r.error });
      }
    }
    check.perBatch.push(row);
  }
  return check;
}
