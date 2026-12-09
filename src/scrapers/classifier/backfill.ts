// src/scrapers/classifier/backfill.ts
// The one-off Max-plan backfill (CATEGORIZATION_REDESIGN.md §4.8, D5):
//
//   npm run db:classify:backfill -- export --evidence offers.json [--dir .categorize-backfill] [--size 250]
//       READ-ONLY. Writes every product with a current offer to batches/batch-NNN.jsonl.
//   npm run db:classify:backfill -- check [--dir …]
//       Validates results/batch-NNN.jsonl against the batches; prints one line per batch.
//   npm run db:classify:backfill -- import --dry [--dir …] [--batch batch-001.jsonl]
//   npm run db:classify:backfill -- import [--dir …] [--batch …]
//       Writes valid results into ProductClassification (upsert per product).
//       Always run --dry first; the real import needs the owner's OK.
//
// Evidence (store labels, description, allowed set) is rebuilt from the database
// and an optional dry-scrape dump: see stored-evidence.ts.
//
// Every product is classified, also those a single-category label settles: D3's
// "not food under a food label" check needs the classifier's answer for them too.
import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "../../lib/db";
import { checkBatches, readInputs, writeBatches } from "./batches";
import { inputHash, promptVersion, type ClassifierInput } from "./classify";
import { loadDump, storedEvidence } from "./stored-evidence";

export { combineAllowed } from "./stored-evidence";

/** Recorded as ProductClassification.model for results from Claude Code subagents. */
export const BACKFILL_MODEL = "claude-code/claude-opus-5-5";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function exportBatches(dir: string) {
  const dump = loadDump(arg("evidence"));
  const now = new Date();
  const products = await db.product.findMany({
    where: { offers: { some: { validUntil: { gte: now } } } },
    orderBy: { id: "asc" },
    select: {
      id: true, name: true, brand: true, description: true, subcategory: true,
      offers: { where: { validUntil: { gte: now } }, select: { storeCategory: true, supermarket: { select: { slug: true } } } },
    },
  });

  const tally = { products: products.length, fromOffer: 0, fromDump: 0, fromSubcategory: 0, noLabel: 0, multiStoreConflicts: 0 };
  const inputs: ClassifierInput[] = products.map((p) => {
    const ev = storedEvidence(p, dump);
    for (const s of ev.labelSources) {
      if (s === "offer") tally.fromOffer++;
      else if (s === "dump") tally.fromDump++;
      else if (s === "subcategory") tally.fromSubcategory++;
      else tally.noLabel++;
    }
    if (ev.multiStoreConflict) tally.multiStoreConflicts++;
    return ev.input;
  });

  const names = writeBatches(inputs, dir, Number(arg("size") ?? 250));
  console.log(
    `Exported ${tally.products} products with a current offer to ${names.length} batches in ${path.join(dir, "batches")}.\n` +
      `Store labels per product-store: ${tally.fromOffer} from the offer, ${tally.fromDump} from the dump, ` +
      `${tally.fromSubcategory} from Product.subcategory, ${tally.noLabel} none. Multi-store conflicts: ${tally.multiStoreConflicts}.`,
  );
}

function check(dir: string) {
  const c = checkBatches(dir);
  for (const b of c.perBatch) {
    console.log(`${b.batch}: ${b.valid}/${b.inputs} valid, ${b.missing} missing, ${b.invalid} invalid, ${b.extra} extra`);
  }
  const notRun = c.retry.filter((r) => r.error === "no result file").length;
  console.log(`Total valid: ${c.results.size}; needing a retry: ${c.retry.length - notRun}; not classified yet: ${notRun}`);
  return c;
}

async function importResults(dir: string, dry: boolean) {
  const only = arg("batch");
  const c = checkBatches(dir);
  const inputs = new Map(readInputs(dir).map((i) => [i.id, i]));
  const version = promptVersion();
  const ids = [...c.results.keys()].filter((id) => !only || batchOf(dir, id) === only);

  const existing = new Map(
    (await db.productClassification.findMany({ where: { productId: { in: ids } }, select: { productId: true, inputHash: true } }))
      .map((r) => [r.productId, r.inputHash]),
  );
  const counts = { create: 0, update: 0, unchanged: 0 };
  const rows = ids.map((id) => {
    const r = c.results.get(id)!;
    const hash = inputHash(inputs.get(id)!);
    const prev = existing.get(id);
    if (prev === undefined) counts.create++;
    else if (prev === hash) counts.unchanged++;
    else counts.update++;
    return { id, r, hash };
  });
  const byCategory = new Map<string, number>();
  for (const { r } of rows) byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + 1);

  console.log(`${dry ? "[dry] Would import" : "Importing"} ${rows.length} classifications (model ${BACKFILL_MODEL}, prompt ${version}): ` +
    `${counts.create} new, ${counts.update} changed, ${counts.unchanged} unchanged. ` +
    `${c.retry.filter((r) => r.error !== "no result file").length} result(s) need a retry and are skipped.`);
  console.log("Classifier category counts: " + [...byCategory].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", "));
  if (dry) return;

  // Sequential, one row at a time: no parallel bursts at production.
  for (const { id, r, hash } of rows) {
    const data = {
      inputHash: hash, category: r.category, isFood: r.isFood, confidence: r.confidence,
      outsideAllowed: r.outsideAllowed, reason: r.reason, model: BACKFILL_MODEL, promptVersion: version,
    };
    await db.productClassification.upsert({ where: { productId: id }, create: { productId: id, ...data }, update: data });
  }
  console.log(`Imported ${rows.length}.`);
}

/** Which batch file an id came from. */
function batchOf(dir: string, id: string): string | undefined {
  batchIndex ??= buildBatchIndex(dir);
  return batchIndex.get(id);
}
let batchIndex: Map<string, string> | undefined;
function buildBatchIndex(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const b of checkBatches(dir).perBatch) {
    const lines = readFileSync(path.join(dir, "batches", b.batch), "utf8").split(/\r?\n/).filter((l) => l.trim());
    for (const l of lines) m.set((JSON.parse(l) as ClassifierInput).id, b.batch);
  }
  return m;
}

async function main() {
  const cmd = process.argv[2];
  const dir = arg("dir") ?? ".categorize-backfill";
  if (cmd === "export") await exportBatches(dir);
  else if (cmd === "check") check(dir);
  else if (cmd === "import") await importResults(dir, flag("dry"));
  else throw new Error("Usage: backfill.ts export|check|import [--dry] [--dir <dir>] [--evidence offers.json] [--batch batch-001.jsonl]");
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
