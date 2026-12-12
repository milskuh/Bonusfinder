// src/lib/search/eval-run.ts
// `npm run eval:search`: runs a search system over the golden query set and
// prints a markdown report (SEARCH_REDESIGN.md §4.7). Read-only: it only selects
// from Product, one query at a time, restricted to the snapshot's product ids.
//
//   npm run eval:search                          # system "today": the live predicate before the redesign
//   npm run eval:search -- --out report.md       # also write the report to a file
//   npm run eval:search -- --json results.json   # also write each query's result ids
//   npm run eval:search -- --limit 30            # list up to 30 wrong/missed products per query
//
// Systems:
//   today  The search predicate as it was at origin/master 6f35ae0 (offers.ts,
//          products.ts and the MCP "breed" mode all use it): a stemmed prefix
//          full-text match on name + brand, OR a substring ILIKE on name, nameEn
//          and brand. Kept here as a copy so the baseline stays measurable after
//          the site's own search changes.
//
// The snapshot (snapshot.json) is the set of products judged in golden-queries.json.
// Products that were deleted or merged since the snapshot are reported and simply
// can't be returned, which shows up as missed.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { db } from "../db";
import { likeEscape, toPrefixTsQuery } from "../queries/search";
import { formatReport, score, type GoldenQueries, type Snapshot } from "./eval";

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

const SYSTEMS: Record<string, (q: string) => Prisma.Sql> = { today: todayPredicate };

async function main() {
  const system = arg("system") ?? "today";
  const predicate = SYSTEMS[system];
  if (!predicate) throw new Error(`unknown --system ${system} (known: ${Object.keys(SYSTEMS).join(", ")})`);

  const golden: GoldenQueries = JSON.parse(readFileSync(GOLDEN_PATH, "utf8"));
  const snapshot: Snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8"));
  if (golden.snapshot !== snapshot.takenAt) {
    throw new Error(`golden-queries.json was judged against ${golden.snapshot}, snapshot.json is ${snapshot.takenAt}`);
  }
  const ids = snapshot.products.map((p) => p.id);

  const [{ n: present }] = await db.$queryRaw<Array<{ n: number }>>(
    Prisma.sql`SELECT count(*)::int AS n FROM "Product" WHERE id = ANY(${ids})`,
  );

  // One query at a time: production database, no bursts.
  const results = new Map<string, string[]>();
  for (const g of golden.queries) {
    const rows = await db.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT p.id FROM "Product" p WHERE p.id = ANY(${ids}) AND ${predicate(g.q)}`,
    );
    results.set(g.q, rows.map((r) => r.id));
  }

  const result = score(golden, snapshot, results);
  let report = formatReport(result, snapshot, { system, listLimit: Number(arg("limit") ?? 15) });
  if (present < ids.length) {
    report += `\n\nNote: ${ids.length - present} snapshot products no longer exist in the database; they count as missed.`;
  }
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
