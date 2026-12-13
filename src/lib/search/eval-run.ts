// src/lib/search/eval-run.ts
// `npm run eval:search`: runs a search system over the golden query set and
// prints a markdown report (SEARCH_REDESIGN.md §4.7). Read-only: it only selects
// from Product, one query at a time, restricted to the snapshot's product ids.
//
//   npm run eval:search                          # system "today": the live predicate before the redesign
//   npm run eval:search -- --out report.md       # also write the report to a file
//   npm run eval:search -- --json results.json   # also write each query's result ids
//   npm run eval:search -- --limit 30            # list up to 30 wrong/missed products per query
//   npm run eval:search -- --system terms --results <dir>   # search terms from batch files
//   npm run eval:search -- --system site                     # the site's search, in the database
//
// Systems:
//   today  The search predicate as it was at origin/master 6f35ae0 (offers.ts,
//          products.ts and the MCP "breed" mode all use it): a stemmed prefix
//          full-text match on name + brand, OR a substring ILIKE on name, nameEn
//          and brand. Kept here as a copy so the baseline stays measurable after
//          the site's own search changes.
//   terms  The redesigned matching (match.ts) over the snapshot, with the search
//          terms the Max-plan subagents wrote to <dir>/results (written by
//          db:search-terms:backfill, validated as in batches.ts). Needs no database.
//          Products without valid terms are matched on their name and brand only.
//   site   The site's own search (src/lib/queries/search.ts) on Product.searchWords,
//          restricted to the snapshot's products, as the feed restricts it to the
//          products on offer. Also checks it against match.ts on the same data
//          (each product's stored Product.searchTerms; as finished words, the
//          search terms of every product plus every word of the snapshot's
//          products): every query must give the same products.
//
// The snapshot (snapshot.json) is the set of products judged in golden-queries.json.
// Products that were deleted or merged since the snapshot are reported and simply
// can't be returned, which shows up as missed.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "../db";
import { likeEscape, toPrefixTsQuery } from "./today";
import { checkBatches } from "../../scrapers/search-terms/batches";
import { formatReport, score, type GoldenQueries, type Snapshot } from "./eval";
import { indexProduct, matchProducts } from "./match";
import { findProducts } from "../queries/search";

const GOLDEN_PATH = path.join(__dirname, "golden-queries.json");
const SNAPSHOT_PATH = path.join(__dirname, "snapshot.json");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** The pre-redesign predicate, verbatim from offers.ts at 6f35ae0 (with the `p.` alias). */
function todayPredicate(q: string): Prisma.Sql {
  const tsq = toPrefixTsQuery(q);
  const like = `%${likeEscape(q)}%`;
  return tsq
    ? Prisma.sql`(
        p."searchVector" @@ to_tsquery('dutch', ${tsq})
        OR p."name" ILIKE ${like}
        OR p."nameEn" ILIKE ${like}
        OR p."brand" ILIKE ${like}
      )`
    : Prisma.sql`(p."name" ILIKE ${like} OR p."nameEn" ILIKE ${like} OR p."brand" ILIKE ${like})`;
}

const SQL_SYSTEMS: Record<string, (q: string) => Prisma.Sql> = { today: todayPredicate };

/** Run a SQL predicate per query, restricted to the snapshot's products. */
async function runSql(predicate: (q: string) => Prisma.Sql, golden: GoldenQueries, ids: string[]) {
  const results = new Map<string, string[]>();
  for (const g of golden.queries) {
    // One query at a time: production database, no bursts.
    const rows = await db.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT p.id FROM "Product" p WHERE p.id = ANY(${ids}) AND ${predicate(g.q)}`,
    );
    results.set(g.q, rows.map((r) => r.id));
  }
  return results;
}

/** Match every query in memory against the snapshot plus the terms in <dir>/results. */
function runTerms(dir: string, golden: GoldenQueries, snapshot: Snapshot) {
  const check = checkBatches(dir);
  const index = snapshot.products.map((p) => indexProduct(p, check.results.get(p.id)?.terms));
  const results = new Map(golden.queries.map((g) => [g.q, matchProducts(index, g.q).ids]));
  const covered = snapshot.products.filter((p) => check.results.has(p.id)).length;
  const note = `Search terms: ${covered} of ${snapshot.products.length} snapshot products have valid terms (${check.retry.length} to retry).`;
  return { results, note };
}

/**
 * The site's search per query, restricted to the snapshot's products, and the
 * same rules in TypeScript (match.ts) on the same data for comparison.
 */
async function runSite(golden: GoldenQueries, ids: string[]) {
  const scope = Prisma.sql`p.id = ANY(${ids})`;
  const results = new Map<string, string[]>();
  const completions: string[] = [];
  for (const g of golden.queries) {
    // One query at a time: production database, no bursts.
    const s = await findProducts(g.q, { scope });
    results.set(g.q, s.hits.map((h) => h.id));
    if (s.mode === "prefix") completions.push(`"${g.q}" → ${s.completion}`);
  }

  const products = await db.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, nameEn: true, brand: true, searchTerms: true },
  });
  // Finished words as the site counts them: every product's search terms (weight
  // A), plus every word of the products being searched.
  const termWords = new Set(
    (await db.$queryRaw<Array<{ word: string }>>(
      Prisma.sql`SELECT DISTINCT unnest(tsvector_to_array(ts_filter("searchWords", '{a}'))) AS word FROM "Product"`,
    )).map((r) => r.word),
  );
  const index = products.map((p) => indexProduct(p, p.searchTerms));
  const scopeWords = new Set(index.flatMap((p) => [...p.termWords, ...p.nameWords, ...p.brandWords]));
  const known = (w: string) => termWords.has(w) || scopeWords.has(w);
  const differ: string[] = [];
  for (const g of golden.queries) {
    const want = new Set(matchProducts(index, g.q, known).ids);
    const got = results.get(g.q)!;
    if (got.length !== want.size || got.some((id) => !want.has(id))) {
      differ.push(`"${g.q}": SQL ${got.length}, match.ts ${want.size}`);
    }
  }
  const withTerms = products.filter((p) => p.searchTerms.length > 0).length;
  const notes = [
    `Search terms: ${withTerms} of ${ids.length} snapshot products have Product.searchTerms.`,
    `Completed while typing: ${completions.length ? completions.join(", ") : "none"}.`,
    differ.length
      ? `PARITY FAILED: ${differ.length} of ${golden.queries.length} queries differ from match.ts: ${differ.join("; ")}.`
      : `Parity: all ${golden.queries.length} queries give the same products as match.ts on the same data.`,
  ];
  return { results, notes };
}

async function main() {
  const system = arg("system") ?? "today";
  if (system !== "terms" && system !== "site" && !SQL_SYSTEMS[system]) {
    throw new Error(`unknown --system ${system} (known: terms, site, ${Object.keys(SQL_SYSTEMS).join(", ")})`);
  }

  const golden: GoldenQueries = JSON.parse(readFileSync(GOLDEN_PATH, "utf8"));
  const snapshot: Snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8"));
  if (golden.snapshot !== snapshot.takenAt) {
    throw new Error(`golden-queries.json was judged against ${golden.snapshot}, snapshot.json is ${snapshot.takenAt}`);
  }
  const ids = snapshot.products.map((p) => p.id);
  const notes: string[] = [];
  let results: Map<string, string[]>;

  if (system === "terms") {
    const dir = arg("results");
    if (!dir) throw new Error("--system terms needs --results <dir>");
    const run = runTerms(path.resolve(dir), golden, snapshot);
    results = run.results;
    notes.push(run.note);
  } else {
    const [{ n: present }] = await db.$queryRaw<Array<{ n: number }>>(
      Prisma.sql`SELECT count(*)::int AS n FROM "Product" WHERE id = ANY(${ids})`,
    );
    if (present < ids.length) notes.push(`${ids.length - present} snapshot products no longer exist in the database; they count as missed.`);
    if (system === "site") {
      const run = await runSite(golden, ids);
      results = run.results;
      notes.push(...run.notes);
    } else {
      results = await runSql(SQL_SYSTEMS[system], golden, ids);
    }
  }

  const result = score(golden, snapshot, results);
  let report = formatReport(result, snapshot, { system, listLimit: Number(arg("limit") ?? 15) });
  for (const n of notes) report += `\n\nNote: ${n}`;
  if (!golden.reviewed) report += "\n\nNote: the judgements in golden-queries.json have not been reviewed by the owner yet.";

  console.log(report);
  const out = arg("out");
  if (out) writeFileSync(out, report + "\n");
  const json = arg("json");
  if (json) writeFileSync(json, JSON.stringify(Object.fromEntries(results), null, 1) + "\n");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
