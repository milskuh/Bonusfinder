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
//       READ-ONLY. Compares ProductSearchTerms with the files, and each product's
//       Product.searchTerms with what apply would write.
//   npm run db:search-terms:backfill -- apply --dry
//   npm run db:search-terms:backfill -- apply
//       Copies each product's terms, with its SearchTermOverride applied, to
//       Product.searchTerms, which the search index is built from (step 4). Writes
//       only the products whose copy differs, one at a time. --dry first; the real
//       run needs the owner's OK.
//   npm run db:search-terms:backfill -- override --product <id> [--add a,b] [--remove c] [--note "…"] [--dry]
//       A one-off fix (D4), stored under the product's match key, then applied.
//       --add and --remove replace the product's earlier fix; with neither, the
//       fix is removed. Production write: --dry first, the owner's OK for each.
//
// Score a directory against the golden set with
//   npm run eval:search -- --system terms --results <dir>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { db } from "../../lib/db";
import { checkBatches, readInputs, readPromptVersion, splitReusable, writeBatches, writePromptVersion } from "./batches";
import { SEARCH_TERMS_SELECT, searchTermsInput } from "./input";
import { termList, withFix } from "./overrides";
import { productMatchKey } from "../product-match";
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
  const scope = await db.product.findMany({ where: { ...inScope(new Date()), searchTermsCache: null }, select: { id: true } });
  console.log(`Files vs ProductSearchTerms: ${same} the same, ${differ} different, ${absent} not stored.`);
  console.log(`Products with a current or upcoming offer and no search terms now: ${scope.length}.`);
  const copies = await wantedTerms();
  const stale = copies.filter(changed).length;
  console.log(`Product.searchTerms: ${copies.length - stale} up to date, ${stale} for apply to write.`);
}

type MatchKeyFields = { name: string; brand: string | null; contentAmount: { toString(): string } | null; contentUnit: string | null };
const matchKey = (p: MatchKeyFields) =>
  productMatchKey({ name: p.name, brand: p.brand, contentAmount: p.contentAmount == null ? null : Number(p.contentAmount), contentUnit: p.contentUnit });

/**
 * Every product with what its Product.searchTerms holds and should hold: its
 * cached terms with its one-off fix applied (overrides.ts). Read-only, three
 * reads one after the other.
 */
async function wantedTerms() {
  const products = await db.product.findMany({
    select: { id: true, name: true, brand: true, contentAmount: true, contentUnit: true, searchTerms: true },
  });
  const cache = new Map((await db.productSearchTerms.findMany({ select: { productId: true, terms: true } })).map((r) => [r.productId, r.terms]));
  const fixes = new Map((await db.searchTermOverride.findMany()).map((f) => [f.productMatchKey, f]));
  return products.map((p) => {
    const fix = fixes.get(matchKey(p));
    return { id: p.id, name: p.name, have: p.searchTerms, want: withFix(cache.get(p.id) ?? [], fix), fixed: Boolean(fix) };
  });
}

const changed = (r: { have: string[]; want: string[] }) => JSON.stringify(r.have) !== JSON.stringify(r.want);

async function apply(dry: boolean) {
  const rows = (await wantedTerms()).filter(changed);
  const set = rows.filter((r) => r.have.length === 0).length;
  const cleared = rows.filter((r) => r.want.length === 0).length;
  const fixed = rows.filter((r) => r.fixed).length;
  console.log(
    `${dry ? "[dry] Would write" : "Writing"} Product.searchTerms for ${rows.length} products: ` +
      `${set} that have none yet, ${rows.length - set - cleared} that change, ${cleared} to clear; ${fixed} of them with a one-off fix.`,
  );
  if (dry) {
    for (const r of rows.filter((r) => r.fixed || r.have.length > 0).slice(0, 20)) {
      console.log(`  ${r.name}: [${r.have.join(", ")}] → [${r.want.join(", ")}]`);
    }
    return;
  }
  // Sequential, one row at a time: no parallel bursts at production. Raw SQL so
  // Product.updatedAt (a Prisma @updatedAt) stays as it was: only the search
  // changes. The trigger in prisma/search_setup.sql rebuilds searchWords.
  let done = 0;
  for (const r of rows) {
    await db.$executeRaw`UPDATE "Product" SET "searchTerms" = ${r.want} WHERE id = ${r.id}`;
    if (++done % 250 === 0) console.log(`  ${done}/${rows.length}`);
  }
  console.log(`Wrote ${rows.length}.`);
}

async function override(dry: boolean) {
  const id = arg("product");
  if (!id) throw new Error("override needs --product <id>");
  const p = await db.product.findUnique({
    where: { id },
    select: { id: true, name: true, brand: true, contentAmount: true, contentUnit: true, searchTerms: true, searchTermsCache: { select: { terms: true } } },
  });
  if (!p) throw new Error(`no product ${id}`);
  const key = matchKey(p);
  const fix = { add: termList(arg("add")), remove: termList(arg("remove")) };
  const clear = fix.add.length === 0 && fix.remove.length === 0;
  const before = await db.searchTermOverride.findUnique({ where: { productMatchKey: key } });
  const cached = p.searchTermsCache?.terms ?? [];
  console.log(`${p.name}${p.brand ? ` (${p.brand})` : ""}, match key ${key}`);
  console.log(`  cached terms: [${cached.join(", ")}]`);
  console.log(`  fix now:      ${before ? `add [${before.add.join(", ")}], remove [${before.remove.join(", ")}]` : "none"}`);
  console.log(`  fix after:    ${clear ? "none" : `add [${fix.add.join(", ")}], remove [${fix.remove.join(", ")}]`}`);
  console.log(`  terms after:  [${withFix(cached, clear ? null : fix).join(", ")}]`);
  if (dry) return console.log("[dry] Nothing written.");
  if (clear) await db.searchTermOverride.deleteMany({ where: { productMatchKey: key } });
  else {
    const note = arg("note") ?? null;
    await db.searchTermOverride.upsert({
      where: { productMatchKey: key },
      create: { productMatchKey: key, ...fix, note },
      update: { ...fix, ...(note != null && { note }) },
    });
  }
  // Every product with this match key gets it; apply writes only what changed.
  await apply(false);
}

async function main() {
  const cmd = process.argv[2];
  const dir = path.resolve(arg("dir") ?? ".search-terms/backfill");
  if (cmd === "export") await exportBatches(dir);
  else if (cmd === "check") check(dir);
  else if (cmd === "import") await importResults(dir, flag("dry"));
  else if (cmd === "verify") await verify(dir);
  else if (cmd === "apply") await apply(flag("dry"));
  else if (cmd === "override") await override(flag("dry"));
  else throw new Error("Usage: backfill.ts export|check|import|verify|apply|override [--dir <dir>] [--dry] [--reuse <dir>] [--snapshot <file>] [--size N] [--product <id> --add a,b --remove c --note …]");
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
