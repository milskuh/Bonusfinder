// src/scrapers/search-terms/backfill.ts
// The one-off Max-plan backfill of search terms (SEARCH_REDESIGN.md §6 step 3, D5;
// SEARCH_BACKFILL_PLAN.md), the same export → subagents → check → import route as
// the categoriser's (src/scrapers/classifier/backfill.ts):
//
//   npm run db:search-terms:backfill -- export [--dir .search-terms/backfill] [--size 150] [--reuse <dir>]
//       READ-ONLY. Every product with a current or upcoming offer goes to batches/.
//       --reuse keeps an earlier run's terms for products whose input hasn't
//       changed (same inputHash, same prompt version): their batches get results
//       right away, so only the rest need a subagent.
//   npm run db:search-terms:backfill -- export --snapshot src/lib/search/snapshot.json --dir <dir>
//       READ-ONLY. Exactly the products of a golden-set snapshot (the prompt pilot).
//   npm run db:search-terms:backfill -- check [--dir …]
//       Validates results/ against batches/; prints one line per batch.
//   npm run db:search-terms:backfill -- import --dry [--dir …]
//   npm run db:search-terms:backfill -- import [--dir …]
//       Upserts valid results into ProductSearchTerms, one product at a time.
//       Always run --dry first; the real import needs the owner's OK.
//   npm run db:search-terms:backfill -- verify [--dir …]
//       READ-ONLY. Compares ProductSearchTerms with the files.
//
// Score a directory against the golden set with
//   npm run eval:search -- --system terms --results <dir>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { db } from "../../lib/db";
import { checkBatches, readInputs, readPromptVersion, splitReusable, writeBatches, writePromptVersion } from "./batches";
import { SEARCH_TERMS_SELECT, searchTermsInput } from "./input";
import { inputHash, promptVersion } from "./terms";

/** Recorded as ProductSearchTerms.model for results from Claude Code subagents. */
export const BACKFILL_MODEL = "claude-code/claude-haiku-5-5";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

/** Products with a current or upcoming offer (D5): an offer that hasn't ended. */
const inScope = (now: Date) => ({ offers: { some: { validUntil: { gte: now } } } });

async function exportBatches(dir: string) {
  const batchDir = path.join(dir, "batches");
  if (existsSync(batchDir) && readdirSync(batchDir).length) throw new Error(`${batchDir} is not empty; export to a new --dir`);
  const size = Number(arg("size") ?? 150);
  const snapshot = arg("snapshot");
  const ids: string[] | undefined = snapshot
    ? JSON.parse(readFileSync(snapshot, "utf8")).products.map((p: { id: string }) => p.id)
    : undefined;

  const products = await db.product.findMany({
    where: ids ? { id: { in: ids } } : inScope(new Date()),
    orderBy: { id: "asc" },
    select: SEARCH_TERMS_SELECT,
  });
  if (ids) {
    const order = new Map(ids.map((id, i) => [id, i]));
    products.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  }
  const inputs = products.map(searchTermsInput);
  const version = promptVersion();
  writePromptVersion(dir, version);

  const reuseDir = arg("reuse");
  let reused: typeof inputs = [];
  let fresh = inputs;
  let names: string[] = [];
  if (reuseDir) {
    const was = readPromptVersion(reuseDir);
    if (was !== version) throw new Error(`${reuseDir} was made with prompt ${was ?? "(not recorded)"}, not the current ${version}`);
    const earlier = checkBatches(reuseDir);
    ({ reused, fresh } = splitReusable(inputs, { inputs: readInputs(reuseDir), results: earlier.results }));
    names = writeBatches(reused, dir, size, 1, earlier.results);
  }
  const todo = writeBatches(fresh, dir, size, names.length + 1);

  console.log(
    `Exported ${inputs.length} products${ids ? ` of ${ids.length} in the snapshot` : " with a current or upcoming offer"} (prompt ${version}).`,
  );
  if (reuseDir) console.log(`Reused from ${reuseDir}: ${reused.length} products in ${names.length} batches, results already written.`);
  console.log(`To write: ${fresh.length} products in ${todo.length} batches${todo.length ? ` (${todo[0]} to ${todo[todo.length - 1]})` : ""}.`);
}

function check(dir: string) {
  const c = checkBatches(dir);
  for (const b of c.perBatch) {
    console.log(`${b.batch}: ${b.valid}/${b.inputs} valid, ${b.missing} missing, ${b.invalid} invalid, ${b.extra} extra`);
  }
  const notRun = c.retry.filter((r) => r.error === "missing").length;
  console.log(`Total valid: ${c.results.size}; invalid, to retry: ${c.retry.length - notRun}; missing: ${notRun}`);
  const was = readPromptVersion(dir);
  console.log(was === promptVersion() ? `Prompt version ${was}: current.` : `Prompt version ${was ?? "(not recorded)"}: NOT the current ${promptVersion()}.`);
  return c;
}

/** The export's prompt version must still be the current one, or every hash would be wrong. */
function requireCurrentPrompt(dir: string): string {
  const version = promptVersion();
  const was = readPromptVersion(dir);
  if (was !== version) throw new Error(`${dir} was exported for prompt ${was ?? "(not recorded)"}, not the current ${version}; export again`);
  return version;
}

async function importResults(dir: string, dry: boolean) {
  const version = requireCurrentPrompt(dir);
  const c = checkBatches(dir);
  const inputs = new Map(readInputs(dir).map((i) => [i.id, i]));
  const ids = [...c.results.keys()];

  const alive = new Set((await db.product.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((p) => p.id));
  const existing = new Map(
    (await db.productSearchTerms.findMany({ where: { productId: { in: ids } }, select: { productId: true, inputHash: true } }))
      .map((r) => [r.productId, r.inputHash]),
  );
  const counts = { create: 0, update: 0, unchanged: 0, gone: 0 };
  const rows: { id: string; terms: string[]; hash: string }[] = [];
  for (const id of ids) {
    if (!alive.has(id)) {
      counts.gone++;
      continue;
    }
    const hash = inputHash(inputs.get(id)!);
    const prev = existing.get(id);
    if (prev === undefined) counts.create++;
    else if (prev === hash) counts.unchanged++;
    else counts.update++;
    rows.push({ id, terms: c.results.get(id)!.terms, hash });
  }

  console.log(
    `${dry ? "[dry] Would import" : "Importing"} ${rows.length} search-term rows (model ${BACKFILL_MODEL}, prompt ${version}): ` +
      `${counts.create} new, ${counts.update} changed, ${counts.unchanged} with the same input. ` +
      `Skipped: ${counts.gone} whose product no longer exists, ${c.retry.length} without a valid result.`,
  );
  if (dry) return;

  // Sequential, one row at a time: no parallel bursts at production.
  let done = 0;
  for (const { id, terms, hash } of rows) {
    const data = { inputHash: hash, terms, model: BACKFILL_MODEL, promptVersion: version };
    await db.productSearchTerms.upsert({ where: { productId: id }, create: { productId: id, ...data }, update: data });
    if (++done % 250 === 0) console.log(`  ${done}/${rows.length}`);
  }
  console.log(`Imported ${rows.length}.`);
}

async function verify(dir: string) {
  const c = checkBatches(dir);
  const inputs = new Map(readInputs(dir).map((i) => [i.id, i]));
  const stored = new Map(
    (await db.productSearchTerms.findMany({
      where: { productId: { in: [...c.results.keys()] } },
      select: { productId: true, inputHash: true, terms: true },
    })).map((r) => [r.productId, r]),
  );
  let same = 0, differ = 0, absent = 0;
  for (const [id, r] of c.results) {
    const s = stored.get(id);
    if (!s) absent++;
    else if (s.inputHash === inputHash(inputs.get(id)!) && JSON.stringify(s.terms) === JSON.stringify(r.terms)) same++;
    else differ++;
  }
  const scope = await db.product.findMany({ where: { ...inScope(new Date()), searchTerms: null }, select: { id: true } });
  console.log(`Files vs ProductSearchTerms: ${same} the same, ${differ} different, ${absent} not stored.`);
  console.log(`Products with a current or upcoming offer and no search terms now: ${scope.length}.`);
}

async function main() {
  const cmd = process.argv[2];
  const dir = path.resolve(arg("dir") ?? ".search-terms/backfill");
  if (cmd === "export") await exportBatches(dir);
  else if (cmd === "check") check(dir);
  else if (cmd === "import") await importResults(dir, flag("dry"));
  else if (cmd === "verify") await verify(dir);
  else throw new Error("Usage: backfill.ts export|check|import|verify [--dir <dir>] [--dry] [--reuse <dir>] [--snapshot <file>] [--size N]");
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
