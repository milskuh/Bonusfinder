/**
 * Pack sizes behind one deal price, read from the store's size text (stored as
 * the product description): "Pak 16 of 36 stuks.", "Zak 115 of 180 gram.",
 * "Alle flessen van 0.7 of 1 liter", "Doosjes met 5 - 25 stuks".
 *
 * The scrapers keep one size per product (contentAmount), so until December
 * 2026 a deal on "16 of 36" Senseo pads showed 5,49 / 36 = 0,15 per pad, while
 * the 16-pack costs 0,34 a pad. When the text names several sizes at one price,
 * the honest answer is a range; when the sizes can't be pinned down, none.
 */

/** What the size text says about the sizes one deal price covers. */
export type PackSizes =
  /** One size, or no size text: the stored contentAmount stands. */
  | { kind: "one" }
  /** Several sizes at one price, from `min` to `max` in the product's contentUnit. */
  | { kind: "range"; min: number; max: number }
  /** Several sizes next to a count of packs or cans, or a price that changes per size. */
  | { kind: "unclear" };

const UNIT = "kilogram|kilo|kg|gram|gr|g|liter|litre|ml|cl|l|stuks|stuk";
const NUM = "\\d+(?:[.,]\\d+)?";
const SEP = "\\s*(?:,|-|–|/|\\bof\\b|\\ben\\b|\\btot\\b)\\s*";
// "4 x 100 gram" (optional multiplier), then "115 of 180", "300,400 of 500", "0,3 - 0,5".
const GROUP = new RegExp(`(?:(\\d+)\\s*[x×]\\s*)?(${NUM}(?:${SEP}${NUM})*)\\s*(${UNIT})\\b`, "gi");
// A count of packs or containers: "8 pakjes", "4 of 6 blikken". The price then
// buys a number of packs we can't size, so there is no per-unit price to give.
const CONTAINERS =
  /\d+\s*(?:pakjes|pakje|pakken|blikken|blikjes|flessen|flesjes|zakjes|zakken|doosjes|dozen|potten|bekers|rollen|tubes)\b/i;
// "Van € 2.79 tot € 3.69": the price itself differs per variant.
const PRICE_VARIES = /\bvan\s*€\s*\d+(?:[.,]\d+)?\s*tot\s*€/i;

/** A size in the base units the products use (kg, l, stuk). */
function toBase(value: number, unit: string): { amount: number; unit: string } {
  switch (unit.toLowerCase()) {
    case "kilogram":
    case "kilo":
    case "kg":
      return { amount: value, unit: "kg" };
    case "gram":
    case "gr":
    case "g":
      return { amount: value / 1000, unit: "kg" };
    case "liter":
    case "litre":
    case "l":
      return { amount: value, unit: "l" };
    case "ml":
      return { amount: value / 1000, unit: "l" };
    case "cl":
      return { amount: value / 100, unit: "l" };
    default:
      return { amount: value, unit: "stuk" };
  }
}

/**
 * The numbers in one group: "16 of 36" → [16, 36], "0,3 - 0,5" → [0.3, 0.5].
 * A comma before exactly three digits after a number of 10 or more is a list,
 * not a decimal: Hoogvliet writes "300,400 of 500 gram".
 */
function numbersIn(group: string): number[] {
  const out: number[] = [];
  for (const raw of group.match(new RegExp(NUM, "g")) ?? []) {
    const list = raw.match(/^(\d{2,}),(\d{3})$/);
    if (list) out.push(Number(list[1]), Number(list[2]));
    else out.push(Number(raw.replace(",", ".")));
  }
  return out;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function packSizes(
  description: string | null | undefined,
  contentAmount: number | null | undefined,
  contentUnit: string | null | undefined,
): PackSizes {
  if (!description || !contentAmount || contentAmount <= 0 || !contentUnit) return { kind: "one" };
  // Only sizes in the product's own unit: "8 stuks, 200 g." is one pack told
  // two ways (Aldi), not a choice between a count and a weight.
  const amounts: number[] = [];
  for (const m of description.matchAll(GROUP)) {
    const times = m[1] ? Number(m[1]) : 1;
    for (const n of numbersIn(m[2])) {
      const size = toBase(n * times, m[3]);
      if (size.unit === contentUnit) amounts.push(round6(size.amount));
    }
  }
  if (new Set(amounts).size < 2) return { kind: "one" };

  if (PRICE_VARIES.test(description) || CONTAINERS.test(description)) return { kind: "unclear" };
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  if (min <= 0) return { kind: "unclear" };
  // The stored size should be one of the sizes named; if not (a "12-pack" deal
  // over "Blik 33 cl"), the text describes something else than the price.
  const stored = round6(contentAmount);
  if (stored < min || stored > max) return { kind: "unclear" };
  return { kind: "range", min, max };
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * The cheapest and dearest price per unit for one item's price over a range of
 * pack sizes: €5,49 over 16–36 pads is 0,1525–0,3431 a pad. Null without a range.
 */
export function unitPriceRange(
  itemPrice: number | null | undefined,
  sizes: PackSizes,
): { low: number; high: number } | null {
  if (sizes.kind !== "range" || itemPrice == null || itemPrice <= 0) return null;
  return { low: round4(itemPrice / sizes.max), high: round4(itemPrice / sizes.min) };
}
