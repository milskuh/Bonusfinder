// src/scrapers/classifier/eval-run.ts
// `npm run eval:categories`: scores a categorisation system against the labelled
// test set and prints a markdown report. The "stored" system does one select on
// Product; nothing here writes to the database.
//
//   npm run eval:categories                         # system "stored": what the site shows now
//   npm run eval:categories -- --out report.md      # also write the report to a file
//   npm run eval:categories -- --system taxonomy --evidence offers.json
//   npm run eval:categories -- --system classifier --evidence offers.json --export <dir> [--batch-size 160]
//   npm run eval:categories -- --system classifier --evidence offers.json --results <dir>
//   npm run eval:categories -- --system api --evidence offers.json [--model claude-haiku-5-5] [--save <dir>]
//
// Systems:
//   stored  Product.category as stored in the database, i.e. what the current code
//           decided at the last scrape (the baseline). Name-only test cases (no
//           product in the database) are scored with today's keyword rules on the
//           name and brand.
//   taxonomy  The new decision (decide.ts): store label map, then keywords within
//           the label's allowed set. Store labels come from --evidence, a file
//           written by `npm run db:scrape -- --dry --dump offers.json`, matched on
//           store + name; a test case missing there uses its stored label (same
//           format for AH, Dirk, DekaMarkt, Hoogvliet, PLUS and Gall). Needs no DB.
//           --no-match overig scores the variant where a multi-category label with
//           no keyword match falls back to OVERIG instead of its main category.
//   classifier  The full decision with classifier results (decideWithClassifier).
//           --export writes the test set as batch files for Claude Code subagents
//           (the Max-plan route, §4.8); --results scores the result files they wrote.
//   api     The same, classifying through the API (needs ANTHROPIC_API_KEY; Haiku
//           5.5 unless --model). --save writes the results in the batch format.
//
// Classifier systems also report the score without the worked examples that
// definitions.md shows the model ("held out"), since those are test-set items.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "../../lib/db";
import { categorize } from "../categorize";
import { decideCategory, decideWithClassifier, type Evidence, type NoMatch } from "../decide";
import { checkBatches, writeBatches } from "./batches";
import { classifyWithApi, definitions, hasApiKey, HAIKU_MODEL, inputFor, type Classification, type ClassifierInput } from "./classify";
import { formatReport, score, type EvalResult, type GoldenItem, type GoldenSet, type Prediction } from "./eval";

const GOLDEN_PATH = path.join(__dirname, "golden-set.json");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** One offer from a dry-scrape dump (run.ts --dump). */
type DumpedOffer = { store: string; name: string; brand: string | null; storeCategory: string | null; description: string | null };

/** Stores whose stored Product.subcategory has the same format as Offer.storeCategory. */
const LABEL_IN_SUBCATEGORY = new Set(["ah", "dirk", "dekamarkt", "hoogvliet", "plus", "gall"]);

/** Test-set item id in batch files: its position in golden-set.json. */
const itemId = (golden: GoldenSet, item: GoldenItem) => `g${golden.items.indexOf(item)}`;

/** The evidence for every test-set item: from the dump when it's there, else the stored label. */
function goldenEvidence(golden: GoldenSet, evidencePath: string | undefined) {
  const dump: DumpedOffer[] = evidencePath ? JSON.parse(readFileSync(evidencePath, "utf8")) : [];
  const byKey = new Map(dump.map((o) => [`${o.store}|${o.name}`, o]));
  let fromDump = 0;
  const evidence = new Map<GoldenItem, { e: Evidence; input: ClassifierInput }>();
  for (const item of golden.items) {
    const store = item.store ?? "";
    const o = byKey.get(`${store}|${item.name}`);
    if (o) fromDump++;
    const storeCategory = o ? o.storeCategory : LABEL_IN_SUBCATEGORY.has(store) ? item.storeLabel : null;
    const brand = o?.brand ?? item.brand;
    const description = o?.description ?? null;
    evidence.set(item, {
      e: { store, name: item.name, hints: [brand, description], storeCategory },
      input: inputFor(itemId(golden, item), { store, name: item.name, brand, description, storeCategory }),
    });
  }
  return { evidence, note: `evidence from the dump for ${fromDump}/${golden.items.length} items` };
}

/** Names of the worked examples in definitions.md (they are test-set items). */
function exampleNames(): Set<string> {
  const section = definitions().split(/^## Worked examples\s*$/m)[1] ?? "";
  return new Set([...section.matchAll(/^- "(.+?)" \(/gm)].map((m) => m[1]));
}

function heldOutLine(golden: GoldenSet, predict: (item: GoldenItem) => Prediction): string {
  const examples = exampleNames();
  const r = score(golden.items.filter((i) => !examples.has(i.name)), predict);
  const pct = r.overall.total ? ((100 * r.overall.correct) / r.overall.total).toFixed(1) : "–";
  const missing = [...examples].filter((n) => !golden.items.some((i) => i.name === n));
  return `- **Held out** (without the ${examples.size} worked examples in definitions.md): ${pct}% (${r.overall.correct} of ${r.overall.total}), non-food in food ${r.nonFoodInFood.length}` +
    (missing.length ? ` — examples not found in the test set: ${missing.join(", ")}` : "");
}

/** Score the full decision with classifier results; extra lines summarise the classifier. */
function scoreWithClassifier(golden: GoldenSet, evidence: Map<GoldenItem, { e: Evidence; input: ClassifierInput }>, results: Map<string, Classification>, noMatch: NoMatch) {
  const conflicts: string[] = [];
  const counts = { llm: 0, source: 0, fallback: 0, high: 0, medium: 0, low: 0 };
  const predict = (item: GoldenItem): Prediction => {
    const { e, input } = evidence.get(item)!;
    const c = results.get(input.id) ?? null;
    const d = decideWithClassifier(e, c, noMatch);
    const why = c ? ` (${c.confidence}): ${c.reason}` : " (no classifier result)";
    return { category: d.category, source: `${d.categorySource}${why}${d.conflict ? ` ⚑ ${d.conflict}` : ""}` };
  };
  const result = score(golden.items, predict);
  for (const item of golden.items) {
    const { e, input } = evidence.get(item)!;
    const c = results.get(input.id) ?? null;
    const d = decideWithClassifier(e, c, noMatch);
    if (!c) counts.fallback++;
    else {
      counts[c.confidence]++;
      if (d.categorySource === "source") counts.source++;
      else counts.llm++;
    }
    if (d.conflict) conflicts.push(`| ${item.name.replace(/\|/g, "\\|")} | ${item.store ?? "–"} | ${item.expected} | ${d.category} | ${d.conflict} |`);
  }
  const extra = [
    heldOutLine(golden, predict),
    `- **Classifier results:** ${results.size} of ${golden.items.length}; decided by the classifier ${counts.llm}, store label kept ${counts.source}, no result (keyword fallback) ${counts.fallback}`,
    `- **Confidence:** high ${counts.high}, medium ${counts.medium}, low ${counts.low}`,
    `- **Flagged for review (conflicts):** ${conflicts.length}`,
  ];
  const conflictTable = conflicts.length
    ? ["", "## Flagged for review", "", "| Product | Store | Expected | Decided | Conflict |", "|---|---|---|---|---|", ...conflicts].join("\n") + "\n"
    : "";
  return { result, extra, conflictTable };
}

function emit(result: EvalResult, title: string, extra: string[] = [], tail = "") {
  let report = formatReport(result, title);
  if (extra.length) {
    const lines = report.split("\n");
    const at = lines.findIndex((l) => l.startsWith("## ")) - 1; // after the headline bullets
    lines.splice(at, 0, ...extra);
    report = lines.join("\n");
  }
  report += tail;
  const out = arg("out");
  if (out) writeFileSync(out, report);
  console.log(report);
}

const today = () => new Date().toISOString().slice(0, 10);

async function main() {
  const system = arg("system") ?? "stored";
  if (!["stored", "taxonomy", "classifier", "api"].includes(system)) {
    throw new Error(`Unknown --system "${system}". Available: stored, taxonomy, classifier, api`);
  }

  const golden = JSON.parse(readFileSync(GOLDEN_PATH, "utf8")) as GoldenSet;
  const noMatch = (arg("no-match") ?? "main") as NoMatch;
  const setNote = `test set v${golden.version}, ${golden.items.length} items`;

  if (system === "taxonomy") {
    const { evidence, note } = goldenEvidence(golden, arg("evidence"));
    const result = score(golden.items, (item): Prediction => {
      const d = decideCategory(evidence.get(item)!.e, noMatch);
      return { category: d.category, source: d.categorySource };
    });
    emit(result, `Category eval: system "taxonomy" (no match → ${noMatch}), ${today()} (${setNote}; ${note})`);
    return;
  }

  if (system === "classifier") {
    const { evidence, note } = goldenEvidence(golden, arg("evidence"));
    const exportDir = arg("export");
    if (exportDir) {
      const inputs = golden.items.map((i) => evidence.get(i)!.input);
      const names = writeBatches(inputs, exportDir, Number(arg("batch-size") ?? 160));
      console.log(`Wrote ${inputs.length} test-set items to ${names.length} batch file(s) in ${path.join(exportDir, "batches")}: ${names.join(", ")}`);
      return;
    }
    const resultsDir = arg("results");
    if (!resultsDir) throw new Error("--system classifier needs --export <dir> or --results <dir>");
    const check = checkBatches(resultsDir);
    for (const b of check.perBatch) console.error(`${b.batch}: ${b.valid}/${b.inputs} valid, ${b.missing} missing, ${b.invalid} invalid, ${b.extra} extra`);
    const { result, extra, conflictTable } = scoreWithClassifier(golden, evidence, check.results, noMatch);
    emit(result, `Category eval: system "classifier" (results in ${resultsDir}), ${today()} (${setNote}; ${note})`, extra, conflictTable);
    return;
  }

  if (system === "api") {
    if (!hasApiKey()) throw new Error("--system api needs ANTHROPIC_API_KEY in the environment.");
    const model = arg("model") ?? HAIKU_MODEL;
    const { evidence, note } = goldenEvidence(golden, arg("evidence"));
    const inputs = golden.items.map((i) => evidence.get(i)!.input);
    const run = await classifyWithApi(inputs, { model, onBatch: (d, t) => console.error(`  ${d}/${t}`) });
    const save = arg("save");
    if (save) {
      mkdirSync(path.join(save, "results"), { recursive: true });
      writeBatches(inputs, save, inputs.length);
      writeFileSync(path.join(save, "results", "batch-001.jsonl"), [...run.results.values()].map((r) => JSON.stringify(r)).join("\n") + "\n");
    }
    const { result, extra, conflictTable } = scoreWithClassifier(golden, evidence, run.results, noMatch);
    extra.push(
      `- **API:** ${model}; ${run.failed.length} failed; tokens in ${run.usage.inputTokens} (cache reads ${run.usage.cacheReadTokens}), out ${run.usage.outputTokens}`,
    );
    emit(result, `Category eval: system "api" (${model}), ${today()} (${setNote}; ${note})`, extra, conflictTable);
    return;
  }

  const ids = golden.items.map((i) => i.productId).filter((id): id is string => id != null);
  const products = await db.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, category: true, categorySource: true },
  });
  const stored = new Map(products.map((p) => [p.id, p]));

  const result = score(golden.items, (item): Prediction => {
    if (item.productId) {
      const p = stored.get(item.productId);
      return p ? { category: p.category, source: p.categorySource } : { category: null };
    }
    const hints = [item.brand].filter(Boolean) as string[];
    return { category: categorize(item.name, hints, { source: item.store }), source: "keywords (name only)" };
  });
  emit(result, `Category eval: system "${system}", ${today()} (${setNote})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
