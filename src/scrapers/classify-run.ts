// src/scrapers/classify-run.ts
// `npm run db:classify`: the daily classifier step (CATEGORIZATION_REDESIGN.md §6
// step 6). Runs after the scrape. Classifies current products that have no cached
// classifier result yet, stores the results (ProductClassification) and applies the
// full decision (redecide.ts) to those products.
//
//   npm run db:classify -- --dry                 # READ-ONLY: what would be sent, and the rough cost
//   npm run db:classify                          # needs ANTHROPIC_API_KEY and CLASSIFIER_MODEL
//   npm run db:classify -- --model claude-haiku-5-5 [--limit 400] [--stale]
//
// Off until both ANTHROPIC_API_KEY and CLASSIFIER_MODEL are set: without them it
// prints why and exits 0, and the scrape's own decision stands (store label,
// cached result or keyword fallback). CLASSIFIER_MODEL is picked from the eval
// (`npm run eval:categories -- --system api --model …`), see CATEGORIZATION.md.
//
// --limit caps the products sent per run (the rest go next run), so a surprise
// never costs more than one run's worth. --stale also re-runs products whose cached
// result was made from different evidence or an older prompt (after editing
// definitions.md or taxonomy.ts).
import { CategorySource } from "@prisma/client";
import { db } from "../lib/db";
import { classifyWithApi, hasApiKey, inputHash, promptVersion, SUPPORTED_MODELS, type ClassifierInput } from "./classifier/classify";
import { storedEvidence } from "./classifier/stored-evidence";
import { productMatchKey } from "./product-match";
import { redecide, writeDecisions } from "./redecide";

const DEFAULT_LIMIT = 400;

/** USD per million tokens (input, output), for the rough cost line only. */
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

/** Current products that need the classifier: no cached result, or (with --stale) an outdated one. */
async function pending(includeStale: boolean): Promise<{ inputs: ClassifierInput[]; missing: number; stale: number; pinned: number }> {
  const now = new Date();
  const overrides = new Set((await db.categoryOverride.findMany({ select: { productMatchKey: true } })).map((o) => o.productMatchKey));
  const products = await db.product.findMany({
    where: { offers: { some: { validUntil: { gte: now } } } },
    orderBy: { createdAt: "desc" }, // newest first, so a capped run does today's products
    select: {
      id: true, name: true, brand: true, description: true, subcategory: true, contentAmount: true, contentUnit: true,
      offers: { where: { validUntil: { gte: now } }, select: { storeCategory: true, supermarket: { select: { slug: true } } } },
      classification: { select: { inputHash: true } },
    },
  });

  const out = { inputs: [] as ClassifierInput[], missing: 0, stale: 0, pinned: 0 };
  for (const p of products) {
    const key = productMatchKey({ name: p.name, brand: p.brand, contentAmount: p.contentAmount == null ? null : Number(p.contentAmount), contentUnit: p.contentUnit });
    if (overrides.has(key)) {
      out.pinned++; // a manual pin decides; the classifier's answer wouldn't be used
      continue;
    }
    const { input } = storedEvidence(p, new Map());
    if (!p.classification) out.missing++;
    else if (p.classification.inputHash !== inputHash(input)) out.stale++;
    else continue;
    if (p.classification && !includeStale) continue;
    out.inputs.push(input);
  }
  return out;
}

async function main() {
  const dry = flag("dry");
  const includeStale = flag("stale");
  const limit = Number(arg("limit") ?? DEFAULT_LIMIT);
  const model = arg("model") ?? process.env.CLASSIFIER_MODEL ?? "";

  if (!dry) {
    if (!model) {
      console.log("Classifier skipped: CLASSIFIER_MODEL is not set (pick one with the eval, see CATEGORIZATION.md).");
      return;
    }
    if (!hasApiKey()) {
      console.log("Classifier skipped: ANTHROPIC_API_KEY is not set.");
      return;
    }
  }
  if (model && !SUPPORTED_MODELS.includes(model)) {
    throw new Error(`CLASSIFIER_MODEL "${model}" is not supported. Use one of: ${SUPPORTED_MODELS.join(", ")}`);
  }

  const { inputs, missing, stale, pinned } = await pending(includeStale);
  const batch = inputs.slice(0, limit);
  console.log(
    `${dry ? "[dry] " : ""}Current products without a classifier result: ${missing}; with an outdated one: ${stale}` +
      `${includeStale ? "" : " (not re-run without --stale)"}; pinned (skipped): ${pinned}. ` +
      `${dry ? "Would send" : "Sending"} ${batch.length}${inputs.length > limit ? ` (capped at --limit ${limit}; ${inputs.length - limit} next run)` : ""}` +
      `${model ? ` to ${model}` : ""}.`,
  );
  if (dry) {
    for (const i of batch.slice(0, 15)) console.log(`  ${i.name} [${i.stores.join(",")}]${i.labels.length ? ` "${i.labels.join(" | ")}"` : ""}`);
    if (batch.length > 15) console.log(`  … ${batch.length - 15} more`);
    // Rough per-product size: ~150 tokens in (definitions cached), ~90 out.
    for (const [m, p] of Object.entries(PRICES)) {
      console.log(`  Rough cost with ${m}: $${((batch.length * (150 * p.input + 90 * p.output)) / 1e6).toFixed(3)}`);
    }
    return;
  }
  if (batch.length === 0) return;

  const run = await classifyWithApi(batch, { model, onBatch: (d, t) => console.log(`  ${d}/${t}…`) });
  const byId = new Map(batch.map((i) => [i.id, i]));
  const version = promptVersion();
  // Sequential, one row at a time: no parallel bursts at production.
  for (const [id, r] of run.results) {
    const data = {
      inputHash: inputHash(byId.get(id)!), category: r.category, isFood: r.isFood, confidence: r.confidence,
      outsideAllowed: r.outsideAllowed, reason: r.reason, model, promptVersion: version,
    };
    await db.productClassification.upsert({ where: { productId: id }, create: { productId: id, ...data }, update: data });
  }

  // Apply the full decision to the products just classified (the same rule as the
  // scrape's post-pass and db:recategorize). A keyword-only decision isn't written.
  const rows = (await redecide({ id: { in: [...run.results.keys()] } })).filter((r) => r.toSource !== CategorySource.rule);
  const written = await writeDecisions(rows);
  const moved = rows.filter((r) => r.to !== r.from);

  const price = PRICES[model];
  const cost = price
    ? ((run.usage.inputTokens - run.usage.cacheReadTokens) * price.input + run.usage.cacheReadTokens * price.input * 0.1 + run.usage.outputTokens * price.output) / 1e6
    : null;
  console.log(
    `Classified ${run.results.size} of ${batch.length} (${run.failed.length} failed, kept as decided). ` +
      `Categories changed: ${moved.length}; rows updated: ${written}; flagged for review: ${rows.filter((r) => r.conflict).length}. ` +
      `Tokens in ${run.usage.inputTokens} (cache reads ${run.usage.cacheReadTokens}), out ${run.usage.outputTokens}` +
      `${cost != null ? `, about $${cost.toFixed(3)}` : ""}.`,
  );
  for (const r of moved.slice(0, 20)) console.log(`  ${r.name}: ${r.from} → ${r.to} (${r.toSource})`);
  for (const f of run.failed.slice(0, 10)) console.log(`  failed ${f.id}: ${f.error}`);
  if (run.failed.length === batch.length) process.exitCode = 1; // every request failed: show it in the Actions log
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
