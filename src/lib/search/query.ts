// src/lib/search/query.ts
// The SQL pieces of the site's search (SEARCH_REDESIGN.md §4.3–§4.4), as pure
// functions so `npm test` covers them without a database. The queries that run
// them are in src/lib/queries/search.ts.
//
// Product.searchWords (prisma/search_setup.sql) holds every whole word a product
// can be found by, folded exactly as searchWords() in match.ts folds them, with a
// weight per source: A = its search terms, B = its name and English name, C = its
// brand. A query is folded the same way here, so every query word is matched as
// one whole lexeme: no stemming, no substrings.
import { Prisma } from "@prisma/client";
import { PREFIX_MIN, searchWords } from "./match";

export { PREFIX_MIN };

/** The words of a query, folded like the index: "Tony's Chocolade" → ["tonys", "chocolade"]. */
export const queryWords = (q: string): string[] => searchWords(q);

const WORD = /^[\p{L}\p{N}]+$/u;

/**
 * One word as a tsquery operand: quoted, with an optional weight (":A") or prefix
 * (":*") suffix. Folded words are letters and digits only, so they can't carry a
 * quote or a tsquery operator; anything else is refused rather than escaped.
 */
export function lexeme(word: string, suffix = ""): string {
  if (!WORD.test(word)) throw new Error(`not a folded search word: ${JSON.stringify(word)}`);
  return `'${word}'${suffix}`;
}

/** Every word as a whole word: "'coca' & 'cola'". */
export const wordsTsQuery = (words: readonly string[]): string => words.map((w) => lexeme(w)).join(" & ");

/** The earlier words whole, the last one as a prefix: "'rode' & 'wij':*". */
export const prefixTsQuery = (head: readonly string[], last: string): string =>
  [...head.map((w) => lexeme(w)), lexeme(last, ":*")].join(" & ");

/** The searchWords column of a table alias, e.g. p."searchWords". */
export function wordsColumn(alias: string): Prisma.Sql {
  if (!/^[a-z]+$/.test(alias)) throw new Error(`bad alias ${alias}`);
  return Prisma.raw(`${alias}."searchWords"`);
}

/** The product has every word as a whole word (in its terms, name, English name or brand). */
export const matchSql = (words: readonly string[], alias = "p"): Prisma.Sql =>
  Prisma.sql`${wordsColumn(alias)} @@ to_tsquery('simple', ${wordsTsQuery(words)})`;

/** Points per query word, by where it matched (D2 as agreed in SEARCH_SWITCH_PLAN.md). */
export const SCORE = { terms: 3, name: 2, brand: 1 } as const;

/**
 * Relevance of a product that matches every word: per word 3 if it's one of the
 * product's search terms, else 2 if it's in the name, else 1 (the brand), summed.
 * A fixed score rather than ts_rank, so equal matches tie and keep the feed's
 * own order.
 */
export function scoreSql(words: readonly string[], alias = "p"): Prisma.Sql {
  const col = wordsColumn(alias);
  // The points are constants in the SQL text, not parameters: a CASE of untyped
  // parameters would come out as text.
  const [terms, name, brand] = [SCORE.terms, SCORE.name, SCORE.brand].map((n) => Prisma.raw(String(n)));
  return Prisma.join(
    words.map(
      (w) => Prisma.sql`(CASE WHEN ${col} @@ to_tsquery('simple', ${lexeme(w, ":A")}) THEN ${terms}
        WHEN ${col} @@ to_tsquery('simple', ${lexeme(w, ":B")}) THEN ${name} ELSE ${brand} END)`,
    ),
    " + ",
  );
}

/** Whether the last word may be completed while typing: long enough (§4.3). */
export const mayComplete = (words: readonly string[]): boolean =>
  words.length > 0 && words[words.length - 1].length >= PREFIX_MIN;

/**
 * Hits with their scores, grouped by score, best first, each group in hit order.
 * The feed shows one group after another (D2), so it pages across them.
 */
export function groupByScore(hits: ReadonlyArray<{ id: string; score: number }>): string[][] {
  const groups = new Map<number, string[]>();
  for (const h of hits) {
    const g = groups.get(h.score);
    if (g) g.push(h.id);
    else groups.set(h.score, [h.id]);
  }
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([, ids]) => ids);
}

/**
 * Which part of each consecutive region a page [skip, skip + take) covers.
 * Regions are shown one after another (the feed: per score, food then non-food),
 * so a page can start in one region and end in the next. Regions the page
 * doesn't reach are left out.
 */
export function sliceRegions(sizes: readonly number[], skip: number, take: number): Array<{ region: number; skip: number; take: number }> {
  const out: Array<{ region: number; skip: number; take: number }> = [];
  let start = 0;
  const end = skip + take;
  for (let region = 0; region < sizes.length; region++) {
    const from = Math.max(skip, start);
    const to = Math.min(end, start + sizes[region]);
    if (to > from) out.push({ region, skip: from - start, take: to - from });
    start += sizes[region];
  }
  return out;
}
