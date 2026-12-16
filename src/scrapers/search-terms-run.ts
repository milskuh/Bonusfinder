// src/scrapers/search-terms-run.ts
// `npm run db:search-terms`: the daily search-terms step (SEARCH_REDESIGN.md §6
// step 5, SEARCH_DAILY_PLAN.md). Runs after the scrape. Sends every product with a
// current or upcoming offer that has no search terms yet, or whose input changed
// since its terms were written, to Sonnet 5.5; stores the results
// (ProductSearchTerms) and copies them, with any one-off fix, to
// Product.searchTerms, which the search index is built from.
//
//   npm run db:search-terms -- --dry             # READ-ONLY: what would be sent, and the rough cost
//   npm run db:search-terms                      # needs ANTHROPIC_API_KEY
//   npm run db:search-terms -- --limit 100
//   npm run db:search-terms -- --model claude-haiku-5-5    # default claude-sonnet-5-5
//   npm run db:search-terms -- --from <export dir> --out <dir> [--dry]
//       No database: the inputs of an earlier export (the prompt pilot's) go
//       through the API, and the results are written to <dir> in the backfill's
//       batch format. Score them with
//       `npm run eval:search -- --system terms --results <dir>`: the API check
//       before go-live (SEARCH_DAILY_PLAN.md §3.3).
//
// Off without ANTHROPIC_API_KEY: it prints why and exits 0. --limit caps the
// products sent per run (the rest go next run), so one run never costs more than
// about $0.40 with Sonnet. A product whose request or result fails keeps what it had and is
// tried again next run.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "../lib/db";
import { changed, wantedTerms, writeCopies } from "./search-terms/apply";
import { batchName, readInputs, writeBatches, writePromptVersion } from "./search-terms/batches";
import { pickPending, SEARCH_TERMS_SELECT, searchTermsInput } from "./search-terms/input";
import {
  API_BATCH_SIZE,
  costOf,
  hasApiKey,
  DEFAULT_MODEL,
  SUPPORTED_MODELS,
  inputHash,
  promptVersion,
  roughCost,
  termsWithApi,
  type SearchTermsInput,
  type TermsRun,
} from "./search-terms/terms";

const DEFAULT_LIMIT = 400;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const usageLine = (run: TermsRun, model: string) =>
  `${run.requests} requests; tokens in ${run.usage.inputTokens} (cache reads ${run.usage.cacheReadTokens}, ` +
  `writes ${run.usage.cacheWriteTokens}), out ${run.usage.outputTokens}, about $${costOf(run.usage, model).toFixed(4)}`;

/** Products with a current or upcoming offer that need terms, newest first. Read-only. */
async function pending() {
  const products = await db.product.findMany({
    where: { offers: { some: { validUntil: { gte: new Date() } } } },
    orderBy: { createdAt: "desc" }, // newest first, so a capped run does today's products
    select: { ...SEARCH_TERMS_SELECT, searchTermsCache: { select: { inputHash: true } } },
  });
  return pickPending(products.map((p) => ({ input: searchTermsInput(p), cachedHash: p.searchTermsCache?.inputHash ?? null })));
}

function printInputs(inputs: readonly SearchTermsInput[]) {
  for (const i of inputs.slice(0, 15)) console.log(`  ${i.name}${i.brand ? ` (${i.brand})` : ""}${i.labels.length ? ` "${i.labels.join(" | ")}"` : ""}`);
  if (inputs.length > 15) console.log(`  … ${inputs.length - 15} more`);
}

/** The daily run: the products that need terms, through the API, into the database. */
async function daily(dry: boolean, limit: number, model: string) {
  if (!dry && !hasApiKey()) {
    console.log("Search terms skipped: ANTHROPIC_API_KEY is not set.");
    return;
  }
  const { todo, missing, changed: inputChanged } = await pending();
  const batch = todo.slice(0, limit);
  console.log(
    `${dry ? "[dry] " : ""}Products on offer without search terms: ${missing}; with terms made from different input: ${inputChanged}. ` +
      `${dry ? "Would send" : "Sending"} ${batch.length}${todo.length > limit ? ` (capped at --limit ${limit}; ${todo.length - limit} next run)` : ""}` +
      ` to ${model}.`,
  );
  if (dry) {
    printInputs(batch);
    if (batch.length) console.log(`  Rough cost: $${roughCost(batch.length, model).toFixed(4)} (${Math.ceil(batch.length / API_BATCH_SIZE)} requests).`);
    return;
  }
  if (batch.length === 0) return;

  const run = await termsWithApi(batch, { model, onBatch: (d, t) => console.log(`  ${d}/${t}…`) });
  const byId = new Map(batch.map((i) => [i.id, i]));
  const version = promptVersion();
  // Sequential, one row at a time: no parallel bursts at production.
  const stored: string[] = [];
  const notStored: { id: string; error: string }[] = [];
  for (const [id, r] of run.results) {
    const data = { inputHash: inputHash(byId.get(id)!), terms: r.terms, model, promptVersion: version };
    try {
      await db.productSearchTerms.upsert({ where: { productId: id }, create: { productId: id, ...data }, update: data });
      stored.push(id);
    } catch (err) {
      // e.g. the product was merged or removed since it was read: nothing to keep.
      notStored.push({ id, error: err instanceof Error ? err.message.split("\n").pop()! : String(err) });
    }
  }

  // Copy the new terms, with any one-off fix, to Product.searchTerms (the same
  // rule as the backfill's apply), only for the products just written.
  const copies = (await wantedTerms(stored)).filter(changed);
  await writeCopies(copies);

  console.log(
    `Stored search terms for ${stored.length} of ${batch.length} products ` +
      `(${run.failed.length} failed and are tried again next run${notStored.length ? `; ${notStored.length} not stored` : ""}). ` +
      `Product.searchTerms updated: ${copies.length}. ${usageLine(run, model)}.`,
  );
  for (const c of copies.slice(0, 10)) console.log(`  ${c.name}: [${c.want.join(", ")}]`);
  for (const f of [...run.failed, ...notStored].slice(0, 10)) console.log(`  failed ${f.id}: ${f.error}`);
  if (run.results.size === 0) process.exitCode = 1; // nothing came back: show it in the Actions log
}

/** The API check: an earlier export's inputs through the API, results to files. No database. */
async function toFiles(from: string, out: string, dry: boolean, model: string) {
  const inputs = readInputs(from);
  console.log(`${dry ? "[dry] " : ""}${inputs.length} products from ${from} → ${out} (prompt ${promptVersion()}, ${model}).`);
  if (dry) {
    console.log(`  Rough cost: $${roughCost(inputs.length, model).toFixed(4)} (${Math.ceil(inputs.length / API_BATCH_SIZE)} requests).`);
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new Error("ANTHROPIC_API_KEY is not set (this SDK version doesn't read an `ant auth login` profile)");
  }

  const run = await termsWithApi(inputs, { model, onBatch: (d, t) => console.log(`  ${d}/${t}…`) });
  // The backfill's layout: batches/ with the inputs, results/ with the valid
  // results (a failed product is simply absent), and the prompt version.
  writePromptVersion(out, promptVersion());
  const names = writeBatches(inputs, out, API_BATCH_SIZE);
  mkdirSync(path.join(out, "results"), { recursive: true });
  names.forEach((name, n) => {
    const lines = inputs
      .slice(n * API_BATCH_SIZE, (n + 1) * API_BATCH_SIZE)
      .flatMap((i) => (run.results.has(i.id) ? [JSON.stringify(run.results.get(i.id))] : []));
    writeFileSync(path.join(out, "results", name), lines.join("\n") + (lines.length ? "\n" : ""));
  });
  console.log(`Wrote ${run.results.size} of ${inputs.length} results (${run.failed.length} failed) to ${out}, ${batchName(1)} to ${names.at(-1)}. ${usageLine(run, model)}.`);
  for (const f of run.failed.slice(0, 10)) console.log(`  failed ${f.id}: ${f.error}`);
}

async function main() {
  const dry = flag("dry");
  const from = arg("from");
  const out = arg("out");
  const model = arg("model") ?? DEFAULT_MODEL;
  if (!SUPPORTED_MODELS.includes(model)) throw new Error(`--model must be one of ${SUPPORTED_MODELS.join(", ")}`);
  if (from || out) {
    if (!from || !out) throw new Error("--from and --out go together");
    return toFiles(path.resolve(from), path.resolve(out), dry, model);
  }
  return daily(dry, Number(arg("limit") ?? DEFAULT_LIMIT), model);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
