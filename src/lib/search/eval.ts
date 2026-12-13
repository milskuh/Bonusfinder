// src/lib/search/eval.ts
// Scores a search system against the golden query set (golden-queries.json) on a
// frozen snapshot of products (snapshot.json). SEARCH_REDESIGN.md §4.7.
//
// Pure functions only, so the scoring is covered by `npm test` without a database.
// The CLI that runs a search system and prints the report lives in eval-run.ts.

/** One product as it was when the snapshot was taken. */
export interface SnapshotProduct {
  id: string;
  name: string;
  brand: string | null;
  nameEn: string | null;
  category: string;
  stores: string[];
}

export interface Snapshot {
  takenAt: string;
  rule: string;
  products: SnapshotProduct[];
}

/**
 * What a query tests. "english" and "typing" queries borrow the judgement of the
 * Dutch query or full word they stand for (`sameAs`).
 */
export const QUERY_KINDS = ["type", "general", "brand", "phrase", "english", "typing"] as const;
export type QueryKind = (typeof QUERY_KINDS)[number];

export interface GoldenQuery {
  q: string;
  kind: QueryKind;
  /** Use the relevant set of this other query (English word, unfinished word). */
  sameAs?: string;
  /** Snapshot product ids a shopper typing `q` wants to see. */
  relevant?: string[];
  /** A case someone reported on the live site. */
  reported?: boolean;
  note?: string;
  /** Judgements the judge was unsure about, for review. "yes" ones are in `relevant`. */
  borderline?: Array<{ id: string; verdict: "yes" | "no"; why: string }>;
}

export interface GoldenQueries {
  version: number;
  /** takenAt of the snapshot the judgements were made against. */
  snapshot: string;
  /** Date the owner reviewed the judgements, or false. */
  reviewed: string | false;
  judgedBy?: string;
  /** Rules the owner decided while reviewing the judgements. */
  reviewRules?: string[];
  queries: GoldenQuery[];
}

/** The relevant product ids per query, with `sameAs` resolved. Throws on a broken set. */
export function relevantSets(golden: GoldenQueries): Map<string, Set<string>> {
  const own = new Map<string, string[]>();
  for (const g of golden.queries) {
    if (own.has(g.q)) throw new Error(`query "${g.q}" appears twice`);
    if (g.sameAs && g.relevant) throw new Error(`query "${g.q}" has both sameAs and relevant`);
    if (!g.sameAs && !g.relevant) throw new Error(`query "${g.q}" has neither sameAs nor relevant`);
    own.set(g.q, g.relevant ?? []);
  }
  const out = new Map<string, Set<string>>();
  for (const g of golden.queries) {
    if (g.sameAs) {
      const target = golden.queries.find((t) => t.q === g.sameAs);
      if (!target) throw new Error(`query "${g.q}": sameAs "${g.sameAs}" is not in the set`);
      if (target.sameAs) throw new Error(`query "${g.q}": sameAs "${g.sameAs}" is itself a sameAs`);
      out.set(g.q, new Set(target.relevant));
    } else {
      out.set(g.q, new Set(g.relevant));
    }
  }
  return out;
}

export interface QueryScore {
  q: string;
  kind: QueryKind;
  reported: boolean;
  /** Results inside the snapshot (results outside it are not judged and not counted). */
  results: number;
  relevant: number;
  /** Results that are relevant. */
  found: number;
  /** Results that are not relevant (ids). */
  wrong: string[];
  /** Relevant products not returned (ids). */
  missed: string[];
  /** found / results; null when there are no results. */
  precision: number | null;
  /** found / relevant; null when nothing is relevant. */
  recall: number | null;
}

/** Score one query. Result ids outside the snapshot are ignored. */
export function scoreQuery(
  g: Pick<GoldenQuery, "q" | "kind" | "reported">,
  resultIds: readonly string[],
  relevant: ReadonlySet<string>,
  snapshotIds: ReadonlySet<string>,
): QueryScore {
  const results = [...new Set(resultIds)].filter((id) => snapshotIds.has(id));
  const returned = new Set(results);
  const wrong = results.filter((id) => !relevant.has(id));
  const missed = [...relevant].filter((id) => !returned.has(id));
  const found = results.length - wrong.length;
  return {
    q: g.q,
    kind: g.kind,
    reported: Boolean(g.reported),
    results: results.length,
    relevant: relevant.size,
    found,
    wrong,
    missed,
    precision: results.length ? found / results.length : null,
    recall: relevant.size ? found / relevant.size : null,
  };
}

export interface Totals {
  queries: number;
  results: number;
  relevant: number;
  found: number;
  wrong: number;
  missed: number;
  /** All results pooled: found / results. */
  precision: number | null;
  /** All relevant products pooled: found / relevant. */
  recall: number | null;
  /** Queries with at least one wrong result. */
  queriesWithWrong: number;
  /** Queries that return nothing although something is relevant. */
  queriesEmptyButRelevant: number;
}

export interface EvalResult {
  scores: QueryScore[];
  totals: Totals;
  byKind: Record<string, Totals>;
  reported: Totals;
}

export function totals(scores: readonly QueryScore[]): Totals {
  const sum = (f: (s: QueryScore) => number) => scores.reduce((a, s) => a + f(s), 0);
  const results = sum((s) => s.results);
  const relevant = sum((s) => s.relevant);
  const found = sum((s) => s.found);
  return {
    queries: scores.length,
    results,
    relevant,
    found,
    wrong: results - found,
    missed: relevant - found,
    precision: results ? found / results : null,
    recall: relevant ? found / relevant : null,
    queriesWithWrong: scores.filter((s) => s.wrong.length > 0).length,
    queriesEmptyButRelevant: scores.filter((s) => s.results === 0 && s.relevant > 0).length,
  };
}

/** Score every golden query. `results` maps each query to the product ids the system returned. */
export function score(
  golden: GoldenQueries,
  snapshot: Snapshot,
  results: ReadonlyMap<string, readonly string[]>,
): EvalResult {
  const sets = relevantSets(golden);
  const snapshotIds = new Set(snapshot.products.map((p) => p.id));
  for (const [q, ids] of sets) {
    for (const id of ids) if (!snapshotIds.has(id)) throw new Error(`query "${q}": relevant id ${id} is not in the snapshot`);
  }
  const scores = golden.queries.map((g) => {
    const got = results.get(g.q);
    if (!got) throw new Error(`no results for query "${g.q}"`);
    return scoreQuery(g, got, sets.get(g.q)!, snapshotIds);
  });
  const byKind: Record<string, Totals> = {};
  for (const kind of QUERY_KINDS) {
    const of = scores.filter((s) => s.kind === kind);
    if (of.length) byKind[kind] = totals(of);
  }
  return { scores, totals: totals(scores), byKind, reported: totals(scores.filter((s) => s.reported)) };
}

// --- Report --------------------------------------------------------------------

const pct = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);

function productLabel(p: SnapshotProduct | undefined, id: string): string {
  if (!p) return id;
  return `${p.name}${p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? ` (${p.brand})` : ""} [${p.category}]`;
}

/**
 * The markdown report: headline totals, totals per kind of query, one row per
 * query, then every wrong and missed product (up to `listLimit` per query).
 */
export function formatReport(
  result: EvalResult,
  snapshot: Snapshot,
  opts: { system: string; listLimit?: number },
): string {
  const byId = new Map(snapshot.products.map((p) => [p.id, p]));
  const limit = opts.listLimit ?? 15;
  const t = result.totals;
  const lines: string[] = [];
  lines.push(`# Search eval: ${opts.system}`, "");
  lines.push(`Snapshot: ${snapshot.products.length} products, taken ${snapshot.takenAt}. ${t.queries} queries.`, "");
  lines.push("| | Results | Wrong | Relevant | Missed | Precision | Recall | Queries with a wrong result | Empty but should find something |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  const row = (label: string, x: Totals) =>
    `| ${label} | ${x.results} | ${x.wrong} | ${x.relevant} | ${x.missed} | ${pct(x.precision)} | ${pct(x.recall)} | ${x.queriesWithWrong} of ${x.queries} | ${x.queriesEmptyButRelevant} |`;
  lines.push(row("**All queries**", t));
  for (const [kind, x] of Object.entries(result.byKind)) lines.push(row(kind, x));
  if (result.reported.queries) lines.push(row("reported cases", result.reported));
  lines.push("", "## Per query", "");
  lines.push("| Query | Kind | Results | Wrong | Relevant | Missed | Precision | Recall |");
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const s of result.scores) {
    lines.push(`| ${s.q}${s.reported ? " (reported)" : ""} | ${s.kind} | ${s.results} | ${s.wrong.length} | ${s.relevant} | ${s.missed.length} | ${pct(s.precision)} | ${pct(s.recall)} |`);
  }
  lines.push("", "## Wrong and missed products", "");
  for (const s of result.scores) {
    if (!s.wrong.length && !s.missed.length) continue;
    lines.push(`### ${s.q}`, "");
    const list = (label: string, ids: string[]) => {
      if (!ids.length) return;
      lines.push(`${label} (${ids.length}):`);
      for (const id of ids.slice(0, limit)) lines.push(`- ${productLabel(byId.get(id), id)}`);
      if (ids.length > limit) lines.push(`- … and ${ids.length - limit} more`);
      lines.push("");
    };
    list("Wrong", s.wrong);
    list("Missed", s.missed);
  }
  return lines.join("\n");
}
