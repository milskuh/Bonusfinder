// src/scrapers/classifier/eval.ts
// Scores a categorisation system against the labelled test set (golden-set.json).
// Pure functions only, so the scoring itself is covered by `npm test` without a
// database or an API key. The CLI that loads predictions lives in eval-run.ts.
//
// Category values are plain strings here, not the Prisma enum: the test set already
// uses MAALTIJDEN and ALCOHOLVRIJ, which the enum only gets in a later rollout step.

export interface GoldenItem {
  productId: string | null; // null for name-only cases carried over from categorize.fixtures.ts
  name: string;
  brand: string | null;
  store: string | null;
  storeLabel: string | null;
  expected: string;
  unsure?: boolean;
  origin: "sample" | "fixture";
  note: string | null;
}

export interface GoldenSet {
  version: number;
  labelledAgainst: string;
  reviewed: string | false;
  items: GoldenItem[];
}

/**
 * Categories that hold food or drink for people. A product whose correct category
 * is non-food landing in one of these is the headline error (goal G1). Baby & kind
 * mixes baby food and nappies, so it counts as neither side.
 */
export const FOOD_CATEGORIES: ReadonlySet<string> = new Set([
  "GROENTE", "FRUIT", "VLEES", "VIS", "VEGETARISCH", "ZUIVEL", "EIEREN", "KAAS",
  "BROOD_BANKET", "DRANKEN", "SODA", "ALCOHOL", "ALCOHOLVRIJ", "KOFFIE", "PASTA_RIJST",
  "MAALTIJDEN", "SNACKS_SNOEP", "DIEPVRIES", "HOUDBAAR", "ONTBIJT",
]);
export const NON_FOOD_CATEGORIES: ReadonlySet<string> = new Set([
  "DROGISTERIJ", "HUISHOUDEN", "HUISDIER", "OVERIG",
]);

/** A product whose correct category is non-food, predicted into a food category. */
export const isNonFoodInFood = (expected: string, predicted: string) =>
  NON_FOOD_CATEGORIES.has(expected) && FOOD_CATEGORIES.has(predicted);

export interface Prediction {
  /** The system's category, or null when it has none for this item (not scored). */
  category: string | null;
  /** What decided it (e.g. a CategorySource value), shown in the report. */
  source?: string | null;
}

export interface ScoredRow extends GoldenItem {
  predicted: string;
  source: string | null;
  correct: boolean;
  nonFoodInFood: boolean;
}

export interface Tally {
  total: number;
  correct: number;
}

export interface EvalResult {
  scored: ScoredRow[];
  skipped: GoldenItem[];
  overall: Tally;
  byStore: Map<string, Tally>;
  /** Sampled current offers vs cases carried over from the old fixtures (mostly past bug reports). */
  byOrigin: Map<string, Tally>;
  /** Per expected category: how many of its products the system got right (recall). */
  byExpected: Map<string, Tally>;
  /** Per predicted category: how many products it put there that belong elsewhere. */
  wronglyIn: Map<string, number>;
  nonFoodInFood: ScoredRow[];
}

const bump = (m: Map<string, Tally>, k: string, ok: boolean) => {
  const t = m.get(k) ?? { total: 0, correct: 0 };
  t.total++;
  if (ok) t.correct++;
  m.set(k, t);
};

export function score(items: readonly GoldenItem[], predict: (item: GoldenItem) => Prediction): EvalResult {
  const scored: ScoredRow[] = [];
  const skipped: GoldenItem[] = [];
  const overall: Tally = { total: 0, correct: 0 };
  const byStore = new Map<string, Tally>();
  const byOrigin = new Map<string, Tally>();
  const byExpected = new Map<string, Tally>();
  const wronglyIn = new Map<string, number>();

  for (const item of items) {
    const p = predict(item);
    if (p.category == null) {
      skipped.push(item);
      continue;
    }
    const correct = p.category === item.expected;
    const row: ScoredRow = {
      ...item,
      predicted: p.category,
      source: p.source ?? null,
      correct,
      nonFoodInFood: isNonFoodInFood(item.expected, p.category),
    };
    scored.push(row);
    overall.total++;
    if (correct) overall.correct++;
    bump(byStore, item.store ?? "(no store)", correct);
    bump(byOrigin, item.origin, correct);
    bump(byExpected, item.expected, correct);
    if (!correct) wronglyIn.set(p.category, (wronglyIn.get(p.category) ?? 0) + 1);
  }

  return { scored, skipped, overall, byStore, byOrigin, byExpected, wronglyIn, nonFoodInFood: scored.filter((r) => r.nonFoodInFood) };
}

const pct = (t: Tally) => (t.total ? `${((100 * t.correct) / t.total).toFixed(1)}%` : "–");
const cell = (s: string | null | undefined) => String(s ?? "–").replace(/\|/g, "\\|");

/** Markdown report: headline figures, per-store and per-category tables, every wrong row. */
export function formatReport(r: EvalResult, title: string): string {
  const lines: string[] = [`# ${title}`, ""];
  lines.push(`- **Accuracy:** ${pct(r.overall)} (${r.overall.correct} of ${r.overall.total})`);
  lines.push(`- **Non-food in a food category:** ${r.nonFoodInFood.length} (target 0)`);
  if (r.skipped.length) lines.push(`- **Not scored:** ${r.skipped.length} (the system has no category for them)`);
  const nf = (o: string) => r.nonFoodInFood.filter((w) => w.origin === o).length;
  lines.push("", "## Per origin", "", "*sample* is the unbiased figure. *fixture* rows are mostly past bug reports, so they score lower by design.", "",
    "| Origin | Accuracy | Correct | Total | Non-food in food |", "|---|---|---|---|---|");
  for (const [k, t] of [...r.byOrigin].sort()) lines.push(`| ${k} | ${pct(t)} | ${t.correct} | ${t.total} | ${nf(k)} |`);
  lines.push("", "## Per store", "", "| Store | Accuracy | Correct | Total |", "|---|---|---|---|");
  for (const [k, t] of [...r.byStore].sort((a, b) => a[0].localeCompare(b[0])))
    lines.push(`| ${k} | ${pct(t)} | ${t.correct} | ${t.total} |`);
  lines.push("", "## Per category", "", "Accuracy is per correct (expected) category. *Wrongly in* counts products the system put in that category that belong elsewhere.", "",
    "| Category | Accuracy | Correct | Total | Wrongly in |", "|---|---|---|---|---|");
  const cats = new Set([...r.byExpected.keys(), ...r.wronglyIn.keys()]);
  for (const k of [...cats].sort()) {
    const t = r.byExpected.get(k) ?? { total: 0, correct: 0 };
    lines.push(`| ${k} | ${pct(t)} | ${t.correct} | ${t.total} | ${r.wronglyIn.get(k) ?? 0} |`);
  }
  if (r.nonFoodInFood.length) {
    lines.push("", "## Non-food in a food category", "", "| Product | Store | Expected | Predicted |", "|---|---|---|---|");
    for (const w of r.nonFoodInFood) lines.push(`| ${cell(w.name)} | ${cell(w.store)} | ${w.expected} | **${w.predicted}** |`);
  }
  const wrong = r.scored.filter((s) => !s.correct);
  lines.push("", `## Every wrong row (${wrong.length})`, "", "| Product | Store | Store label | Expected | Predicted | Decided by |", "|---|---|---|---|---|---|");
  for (const w of wrong.sort((a, b) => a.expected.localeCompare(b.expected) || a.name.localeCompare(b.name)))
    lines.push(`| ${cell(w.name)}${w.unsure ? " *(unsure)*" : ""} | ${cell(w.store)} | ${cell(w.storeLabel)} | ${w.expected} | **${w.predicted}** | ${cell(w.source)} |`);
  return lines.join("\n") + "\n";
}
