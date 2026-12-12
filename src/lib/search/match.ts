// src/lib/search/match.ts
// The search matching rules (SEARCH_REDESIGN.md §4.3), as pure functions:
//
// - Words are letters and digits, with accents folded and apostrophes dropped,
//   so "Tony's" = "tonys" and "cafeïne" = "cafeine".
// - Every query word must match a whole indexed word: a search term written for
//   the product, or a word of its name, English name or brand. No substrings, so
//   "cola" never finds "chocolade".
// - The last query word may match the start of a word, only when the whole-word
//   search finds nothing, the word has at least PREFIX_MIN letters, and it isn't
//   a finished word (then it's finished, not half-typed; see matchProducts).
//   It completes to one word: the most common indexed word that starts with it
//   (among products matching the earlier words), as a search box suggestion
//   would. So "choc" finds chocolate while typing, "kaa" finds kaas and not
//   kaarsen, and "ham" never finds "hamburger".
//
// The eval runs these over the snapshot; the SQL builder for the site (rollout
// step 4) must give the same answers.

/** Shortest unfinished last word that may match as a prefix. */
export const PREFIX_MIN = 3;

/** Fold one piece of text into search words. */
export function searchWords(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** What one product can be found by. */
export interface IndexedProduct {
  id: string;
  /** Words of the search terms written for the product (weight A). */
  termWords: ReadonlySet<string>;
  /** Words of the name and English name (weight B). */
  nameWords: ReadonlySet<string>;
  /** Words of the brand (weight C). */
  brandWords: ReadonlySet<string>;
}

export function indexProduct(
  p: { id: string; name: string; nameEn: string | null; brand: string | null },
  terms: readonly string[] | null | undefined,
): IndexedProduct {
  return {
    id: p.id,
    termWords: new Set((terms ?? []).flatMap(searchWords)),
    nameWords: new Set([...searchWords(p.name), ...searchWords(p.nameEn)]),
    brandWords: new Set(searchWords(p.brand)),
  };
}

const hasWord = (p: IndexedProduct, w: string) => p.termWords.has(w) || p.nameWords.has(w) || p.brandWords.has(w);

function* allWords(p: IndexedProduct): Generator<string> {
  const seen = new Set<string>();
  for (const set of [p.termWords, p.nameWords, p.brandWords]) for (const w of set) if (!seen.has(w)) { seen.add(w); yield w; }
}

/**
 * The most common word starting with `prefix` in `products` (by how many
 * products have it), ties to the shorter word, then alphabetical. Null if none.
 */
export function completeWord(products: readonly IndexedProduct[], prefix: string): string | null {
  const counts = new Map<string, number>();
  for (const p of products) for (const w of allWords(p)) if (w.startsWith(prefix)) counts.set(w, (counts.get(w) ?? 0) + 1);
  let best: [string, number] | null = null;
  for (const c of counts) {
    if (!best || c[1] > best[1] || (c[1] === best[1] && (c[0].length < best[0].length || (c[0].length === best[0].length && c[0] < best[0])))) best = c;
  }
  return best?.[0] ?? null;
}

export type MatchMode = "exact" | "prefix" | "none";

export interface MatchResult {
  ids: string[];
  mode: MatchMode;
  /** In prefix mode: the word the unfinished last word was completed to. */
  completion?: string;
}

/**
 * The products a query finds, in index order, and how the last word matched.
 * An empty query (no letters or digits) finds nothing.
 *
 * `isKnownWord` says whether a word is a finished word, which is never widened
 * to a prefix: with no ham on offer, "ham" finds nothing rather than hamburgers.
 * It defaults to the words of `index` itself. The site (src/lib/queries/search.ts)
 * also counts the search terms of every product, on offer or not, but not the
 * name words of products outside the search: "choc" in an old "OREO Milk choc"
 * mustn't stop "choc" completing to chocolade.
 */
export function matchProducts(
  index: readonly IndexedProduct[],
  query: string,
  isKnownWord: (w: string) => boolean = (w) => index.some((p) => hasWord(p, w)),
): MatchResult {
  const words = searchWords(query);
  if (words.length === 0) return { ids: [], mode: "none" };
  const head = words.slice(0, -1);
  const last = words[words.length - 1];
  const base = index.filter((p) => head.every((w) => hasWord(p, w)));
  const exact = base.filter((p) => hasWord(p, last));
  if (exact.length) return { ids: exact.map((p) => p.id), mode: "exact" };
  if (last.length >= PREFIX_MIN && !isKnownWord(last)) {
    const completion = completeWord(base, last);
    if (completion) return { ids: base.filter((p) => hasWord(p, completion)).map((p) => p.id), mode: "prefix", completion };
  }
  return { ids: [], mode: "none" };
}
