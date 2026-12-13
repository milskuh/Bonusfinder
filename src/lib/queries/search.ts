// src/lib/queries/search.ts
// The site's search (SEARCH_REDESIGN.md §4.3–§4.5, SEARCH_SWITCH_PLAN.md): one
// builder for the feed, /api/products/search and the MCP tools, so a link the MCP
// builds shows the same products as the MCP found.
//
// - Every query word must be a whole word of the product: one of its search
//   terms, or a word of its name, English name or brand (Product.searchWords,
//   prisma/search_setup.sql). No substrings: "cola" never finds "chocolade".
// - Only when that finds nothing, the last word may be unfinished (typing): if it
//   has at least PREFIX_MIN letters and isn't a finished word, it completes to
//   the most common word starting with it among the products being searched, like
//   a search-box suggestion. "kaa" → kaas, "hein" → heineken. A finished word is
//   one of the search terms of any product, on offer or not, or any word of a
//   product being searched: "ham" with no ham on offer finds nothing rather than
//   hamburgers. Words that only occur in the names of products being searched for
//   nothing don't count, so "choc" still completes to chocolade although an old
//   "OREO Milk choc" has it (found in rollout step 4).
// - Each hit has a score (query.ts scoreSql): per word 3 for a search term, 2 for
//   the name, 1 for the brand only. The feed's default sort shows the highest
//   score first (D2).
//
// This must give the same answers as matchProducts() in src/lib/search/match.ts,
// which the eval scores; `eval:search -- --system site` checks that.
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { lexeme, mayComplete, matchSql, prefixTsQuery, queryWords, scoreSql, wordsTsQuery } from "@/lib/search/query";

export interface SearchHit {
  id: string;
  score: number;
}

export interface SearchResult {
  /** The words every hit has: the query's, with the last completed in prefix mode. Empty: nothing to search for. */
  words: string[];
  /** "prefix": the last word was completed. "none": no letters or digits, or nothing to complete to. */
  mode: "exact" | "prefix" | "none";
  completion?: string;
  /** The matching products in scope, highest score first, then by id. */
  hits: SearchHit[];
}

/** Products with an offer that hasn't ended (current or upcoming): what the feed and the MCP tools search. */
export const onOfferScope = (now: Date): Prisma.Sql =>
  Prisma.sql`EXISTS (SELECT 1 FROM "Offer" so WHERE so."productId" = p.id AND so."validUntil" >= ${now})`;

/** Every product: what /api/products/search searches. */
export const allProductsScope: Prisma.Sql = Prisma.sql`TRUE`;

/**
 * The products a query finds within `scope` (a condition on Product alias `p`).
 * Two queries at most for a whole-word hit or a finished word; three when the last
 * word is completed. `limit` caps the hits (highest scores kept).
 */
export async function findProducts(
  q: string,
  opts: { scope: Prisma.Sql; prefix?: boolean; limit?: number },
): Promise<SearchResult> {
  const limit = opts.limit ?? 5000;
  const words = queryWords(q);
  if (words.length === 0) return { words, mode: "none", hits: [] };

  const hits = await hitsFor(words, opts.scope, limit);
  if (hits.length > 0 || opts.prefix === false || !mayComplete(words)) return { words, mode: "exact", hits };

  const [completion] = await completeLastWords([words], opts.scope);
  if (!completion) return { words, mode: "none", hits: [] };
  const completed = [...words.slice(0, -1), completion];
  return { words: completed, mode: "prefix", completion, hits: await hitsFor(completed, opts.scope, limit) };
}

async function hitsFor(words: string[], scope: Prisma.Sql, limit: number) {
  return db.$queryRaw<SearchHit[]>(Prisma.sql`
    SELECT p.id, (${scoreSql(words)})::int AS score
    FROM "Product" p
    WHERE ${matchSql(words)} AND ${scope}
    ORDER BY score DESC, p.id
    LIMIT ${limit}
  `);
}

/**
 * For each query (its folded words), the word its unfinished last word completes
 * to, or null: when the last word is too short, is a finished word (one of the
 * search terms of any product, or any word of a product in scope), or starts no
 * word in scope. One query for any number of queries, so the MCP shopping list
 * stays one round.
 *
 * The completion is the most common word starting with the last word among the
 * products in scope that have every earlier word, counted in products; ties go to
 * the shorter word, then to the first in code-point order (completeWord() in
 * match.ts).
 */
export async function completeLastWords(
  queries: ReadonlyArray<readonly string[]>,
  scope: Prisma.Sql,
): Promise<Array<string | null>> {
  const todo = queries.map((words, i) => ({ words, i })).filter(({ words }) => mayComplete(words));
  const out: Array<string | null> = queries.map(() => null);
  if (todo.length === 0) return out;

  const lasts = todo.map(({ words }) => words[words.length - 1]);
  const wholes = lasts.map((w) => wordsTsQuery([w]));
  const asTerms = lasts.map((w) => lexeme(w, ":A"));
  const prefixes = todo.map(({ words }) => prefixTsQuery(words.slice(0, -1), words[words.length - 1]));
  const rows = await db.$queryRaw<Array<{ pos: number; completion: string | null }>>(Prisma.sql`
    SELECT t.pos::int AS pos,
      CASE WHEN EXISTS (SELECT 1 FROM "Product" k WHERE k."searchWords" @@ to_tsquery('simple', t.term))
             OR EXISTS (SELECT 1 FROM "Product" p WHERE p."searchWords" @@ to_tsquery('simple', t.whole) AND ${scope}) THEN NULL
      ELSE (
        SELECT w.word
        FROM (
          SELECT unnest(tsvector_to_array(p."searchWords")) AS word
          FROM "Product" p
          WHERE p."searchWords" @@ to_tsquery('simple', t.prefix) AND ${scope}
        ) w
        WHERE starts_with(w.word, t.last)
        GROUP BY w.word
        ORDER BY count(*) DESC, length(w.word), w.word COLLATE "C"
        LIMIT 1
      ) END AS completion
    FROM unnest(${lasts}::text[], ${wholes}::text[], ${asTerms}::text[], ${prefixes}::text[]) WITH ORDINALITY AS t(last, whole, term, prefix, pos)
  `);
  for (const r of rows) out[todo[r.pos - 1].i] = r.completion;
  return out;
}
