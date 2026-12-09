// src/scrapers/classifier/batches.ts
// Batch files for the Claude Code (Max plan) route (CATEGORIZATION_REDESIGN.md §4.8):
// write classifier inputs to batches/batch-NNN.jsonl, let one subagent per batch
// write results/batch-NNN.jsonl, then read and validate every result here with the
// same checks the API route uses. File contents never need to pass through the
// coordinating chat: it only sees the summary these functions return.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkResult, inputLine, type Classification, type ClassifierInput } from "./classify";

export const batchName = (n: number) => `batch-${String(n).padStart(3, "0")}.jsonl`;

/** Write inputs to `<dir>/batches/batch-NNN.jsonl`, `size` per file. Returns the file names. */
export function writeBatches(inputs: ClassifierInput[], dir: string, size: number): string[] {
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
  /** Valid results by input id. */
  results: Map<string, Classification>;
  /** Per batch: how many inputs, valid results and problems. */
  perBatch: { batch: string; inputs: number; valid: number; missing: number; invalid: number; extra: number }[];
  /** Inputs with no valid result in any batch (missing, invalid or duplicated): the retry list. */
  retry: { id: string; batch: string; error: string }[];
}

/** Read every batch and its result file under `dir` and validate the results. */
export function checkBatches(dir: string): BatchCheck {
  const check: BatchCheck = { results: new Map(), perBatch: [], retry: [] };
  const batchDir = path.join(dir, "batches");
  for (const batch of readdirSync(batchDir).filter((f) => f.endsWith(".jsonl")).sort()) {
    const inputs = readJsonl(path.join(batchDir, batch)) as ClassifierInput[];
    const resultFile = path.join(dir, "results", batch);
    const raw = existsSync(resultFile) ? readJsonl(resultFile) : [];
    const byId = new Map<string, unknown[]>();
    for (const r of raw) {
      const id = (r as { id?: unknown })?.id;
      const key = typeof id === "string" ? id : "";
      byId.set(key, [...(byId.get(key) ?? []), r]);
    }
    const known = new Set(inputs.map((i) => i.id));
    const row = { batch, inputs: inputs.length, valid: 0, missing: 0, invalid: 0, extra: 0 };
    for (const [id, rs] of byId) if (!known.has(id)) row.extra += rs.length;
    for (const input of inputs) {
      const rs = byId.get(input.id) ?? [];
      if (rs.length === 0) {
        row.missing++;
        check.retry.push({ id: input.id, batch, error: existsSync(resultFile) ? "missing" : "no result file" });
        continue;
      }
      if (rs.length > 1) {
        row.invalid++;
        check.retry.push({ id: input.id, batch, error: `${rs.length} results` });
        continue;
      }
      const c = checkResult(input, rs[0]);
      if (c.ok) {
        row.valid++;
        check.results.set(input.id, c.value);
      } else {
        row.invalid++;
        check.retry.push({ id: input.id, batch, error: c.error });
      }
    }
    check.perBatch.push(row);
  }
  // A product that failed in one batch and was redone in a retry batch is done.
  check.retry = check.retry.filter((r) => !check.results.has(r.id));
  return check;
}

/** Read all inputs back from `<dir>/batches` (e.g. to build a retry batch). */
export function readInputs(dir: string): ClassifierInput[] {
  const batchDir = path.join(dir, "batches");
  return readdirSync(batchDir)
    .filter((f) => f.endsWith(".jsonl"))
    .sort()
    .flatMap((f) => readJsonl(path.join(batchDir, f)) as ClassifierInput[]);
}
