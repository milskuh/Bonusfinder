// src/scrapers/source-size.ts
// Reads a pack size from a store's own size label ("Zak 500 gram", "Per 550 g",
// "Alle flessen à 75 cl", "6X33CL", "4 x 1,5 l", Aldi's salesUnit "750 g") into
// the contentAmount / contentUnit a scraper sends. Used only on a label that is
// meant to state the pack size, never on a product name.
//
// Strict on purpose: the pack size is part of the product match key
// (product-match.ts), and a wrong size puts a deal on the wrong product or
// gives it a wrong price per kg. So anything that is not one clear size gives
// null: a range ("175-250 g"), a choice ("6x 350 of 6x 400 gram", "750 ml/2-pack"),
// an estimate ("ca. 300 g"), an exclusion ("M.U.V. … 1000 ml"), a count of
// something else ("50 capsules", "65 wasbeurten", "2-3 pers"), a count of items
// at a size ("24 blikken à 33cl": the can's size, not the tray's), "per stuk" or a
// single piece (which says nothing about the article), and two different sizes.
//
// Multipacks are the total, as product-match.ts reads them from a name:
// "6X33CL" is 1.98 l, "4X6X33CL" is 7.92 l, "24x250ml" is 6 l.
//
// Pure and DB-free (source-size.test.ts).

export interface SourceSize {
  contentAmount: number;
  contentUnit: "kg" | "l" | "stuk";
}

const UNITS: Record<string, { unit: SourceSize["contentUnit"]; factor: number }> = {
  kilogram: { unit: "kg", factor: 1 },
  kilo: { unit: "kg", factor: 1 },
  kg: { unit: "kg", factor: 1 },
  gram: { unit: "kg", factor: 0.001 },
  grams: { unit: "kg", factor: 0.001 },
  grm: { unit: "kg", factor: 0.001 },
  gr: { unit: "kg", factor: 0.001 },
  g: { unit: "kg", factor: 0.001 },
  liter: { unit: "l", factor: 1 },
  liters: { unit: "l", factor: 1 },
  litre: { unit: "l", factor: 1 },
  ltr: { unit: "l", factor: 1 },
  l: { unit: "l", factor: 1 },
  dl: { unit: "l", factor: 0.1 },
  centiliter: { unit: "l", factor: 0.01 },
  cl: { unit: "l", factor: 0.01 },
  milliliter: { unit: "l", factor: 0.001 },
  ml: { unit: "l", factor: 0.001 },
  stuks: { unit: "stuk", factor: 1 },
  stuk: { unit: "stuk", factor: 1 },
  stk: { unit: "stuk", factor: 1 },
  st: { unit: "stuk", factor: 1 },
};

const UNIT_ALT = Object.keys(UNITS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const NUM = "\\d+(?:[.,]\\d+)?";
// Up to two multipliers, then an amount and a unit: "500 g", "6x33cl", "4 x 6 x 330 ml".
const SIZE_RE = new RegExp(
  `(?<![\\w.,])(?:(\\d+)\\s*[x×]\\s*)?(?:(\\d+)\\s*[x×]\\s*)?(${NUM})\\s*(${UNIT_ALT})(?![a-z])\\.?`,
  "gi",
);

/** Labels that never state one sure pack size. */
const REJECT: readonly RegExp[] = [
  /(?:^|[^a-z])(?:ca|circa|ongeveer|varieert|vanaf|tot)(?:[^a-z]|$)|±/i, // an estimate or a range in words
  /m\.?\s?u\.?\s?v\b|\bbehalve\b|\buitgezonderd\b/i, // an exclusion names another product's size
  /\d\s*[-–]\s*\d/, // a range: 175-250 g, 750-1000 ml
  /\d\D{0,30}?(?:\bof\b|\ben\b|\/)\D{0,30}?\d/i, // a choice: 6x 350 of 6x 400 gram, 750 ml/2-pack, 6 flesjes of los blik à 50 cl
  /\d+\s+[a-z]+(?:\s+[a-z]+)?\s+[àá]\s*\d/i, // a count of items at a size: "24 blikken à 33cl" is the can, not the tray
  /\d+\s*(?:capsules?|cups?|pads?|wasbeurten|wb|rollen|zakjes|tabs|tabletten|doekjes|plakken|porties|pers(?:onen)?|min(?:uten)?)\b/i,
];

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The pack size a store's size label states, or null when it states none or
 * not one clear size (see the header).
 */
export function parseSourceSize(label: string | null | undefined): SourceSize | null {
  const text = (label ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!text || REJECT.some((re) => re.test(text))) return null;

  const sizes: SourceSize[] = [];
  for (const m of text.matchAll(SIZE_RE)) {
    const [, outer, inner, amountText, unitText] = m;
    // "1.000 g": a thousands separator or a decimal? Not a guess to make.
    if (/^\d+\.\d{3}$/.test(amountText)) return null;
    const base = UNITS[unitText.toLowerCase()];
    const amount = Number(amountText.replace(",", "."));
    const count = Number(outer ?? 1) * Number(inner ?? 1);
    if (!base || !(amount > 0) || !(count > 0)) return null;
    const total = round3(amount * base.factor * count);
    // One piece says nothing about the article ("per stuk", "1 Stk.").
    if (base.unit === "stuk" && (total < 2 || !Number.isInteger(total))) return null;
    sizes.push({ contentAmount: total, contentUnit: base.unit });
  }
  return sharedSize(sizes);
}

/** A size from separate amount and unit fields (Hoogvliet `{volume: "750", unit: "Gram"}`). */
export function sourceSizeFromParts(amount: string | number | null | undefined, unit: string | null | undefined): SourceSize | null {
  if (amount == null || amount === "" || !unit) return null;
  return parseSourceSize(`${amount} ${unit}`);
}

/**
 * The one size every product of a deal has, or null when any has none or two
 * differ: a deal on "Alle Robijn" in twelve sizes has no pack size.
 */
export function sharedSize(sizes: readonly (SourceSize | null)[]): SourceSize | null {
  if (sizes.length === 0) return null;
  const [first] = sizes;
  if (!first) return null;
  const same = sizes.every(
    (s) => s != null && s.contentUnit === first.contentUnit && Math.abs(s.contentAmount - first.contentAmount) < 1e-9,
  );
  return same ? { ...first } : null;
}
