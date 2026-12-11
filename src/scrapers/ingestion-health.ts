// src/scrapers/ingestion-health.ts
// The relative check on a store's scrape: did it return far fewer offers than the
// store's recent runs? Kept database-free so the rule is unit-tested without a
// database (see ingestion-health.test.ts); run.ts reads and writes IngestionRun.
//
// The freshness floor in run.ts catches a store that returns (almost) nothing. It
// misses a partial collapse: a scraper that normally finds ~300 offers and now,
// without an exception, finds 60 (a changed page layout, one category page
// blocked). This check compares the run with the median of the store's recent
// runs and flags a drop.
//
// What is counted is the offers running at scrape time, not every offer returned.
// Stores such as Hoogvliet and Dirk publish next week's ad days early, so their
// total count roughly doubles until the week changes and then halves again. That
// halving is normal, and a total-count rule would flag it every week.

/** A run counts as a drop below this share of the recent median. */
export const DROP_RATIO = 0.5;
/** Recent runs taken into the median. Three runs a day: about two days. */
export const BASELINE_RUNS = 7;
/** No verdict until a store has this many earlier runs: a median of one or two is noise. */
export const MIN_BASELINE_RUNS = 3;

/** How many scraped offers are running at `now` (validFrom ≤ now ≤ validUntil). */
export function countRunning(offers: { validFrom: Date; validUntil: Date }[], now: Date): number {
  const t = now.getTime();
  return offers.filter((o) => o.validFrom.getTime() <= t && o.validUntil.getTime() >= t).length;
}

export interface DropVerdict {
  /** True when this run is below DROP_RATIO of the recent median. */
  dropped: boolean;
  /** The median it was compared with, or null when there were too few earlier runs. */
  median: number | null;
}

/**
 * Compare this run's running-offer count with the store's earlier runs (newest
 * first; only runs that were saved). Earlier drops stay in the baseline on
 * purpose: when a store's ad really does shrink for good, the median follows it
 * within a few runs and the warning stops by itself.
 */
export function dropVerdict(running: number, earlier: number[]): DropVerdict {
  const recent = earlier.slice(0, BASELINE_RUNS);
  if (recent.length < MIN_BASELINE_RUNS) return { dropped: false, median: null };
  const median = medianOf(recent);
  return { dropped: running < median * DROP_RATIO, median };
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
