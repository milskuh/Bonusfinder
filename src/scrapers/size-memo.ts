// src/scrapers/size-memo.ts
// Remembers what a store's product data said about a deal's pack size, so a
// scraper asks once per deal instead of every night. Albert Heijn lists a
// group's pack sizes only per product (bonuspage/v1/segment), one request per
// group: about 86 a night without this, after the first run only new deals.
//
// The memo is keyed by the deal's name (normalised), because that is what the
// product is matched on (product-match.ts). The scraper must still SEND the
// remembered size on every scrape: the size is part of the match key, and a
// deal sent once with and once without it would hop between two products.
//
// "No one pack size" is remembered too ("Alle AH Scharrel kipkluifjes" in 500
// and 900 g), so such a deal is not asked again either. Every answer is asked
// again after RECHECK_DAYS, in case the store changed what the deal covers.
//
// A failed request is never remembered. Saving happens in run.ts, and never
// on a dry run.
import type { SourceSize } from "./source-size";

export const RECHECK_DAYS = 28;

export interface MemoEntry {
  key: string;
  contentAmount: number | null;
  contentUnit: string | null;
  checkedAt: Date;
}

/** The memo key of a deal name: case, spacing and accents as they come. */
export function memoKey(name: string): string {
  return name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

export type MemoAnswer = { known: false } | { known: true; size: SourceSize | null };

/** One store's memo for one scrape: read once, saved after (run.ts). */
export class SizeMemo {
  private readonly entries = new Map<string, MemoEntry>();
  private readonly fresh = new Map<string, MemoEntry>();

  constructor(
    readonly store: string,
    entries: Iterable<MemoEntry> = [],
    private readonly now = new Date(),
  ) {
    for (const e of entries) this.entries.set(e.key, e);
  }

  /** What is known about this deal's size, unless it is RECHECK_DAYS old. */
  lookup(name: string): MemoAnswer {
    const key = memoKey(name);
    const e = this.fresh.get(key) ?? this.entries.get(key);
    if (!e || this.now.getTime() - e.checkedAt.getTime() > RECHECK_DAYS * 864e5) return { known: false };
    if (e.contentAmount == null || !e.contentUnit) return { known: true, size: null };
    return { known: true, size: { contentAmount: e.contentAmount, contentUnit: e.contentUnit as SourceSize["contentUnit"] } };
  }

  /** Remember the answer the store gave (null: asked, no one pack size). */
  remember(name: string, size: SourceSize | null): void {
    const key = memoKey(name);
    this.fresh.set(key, {
      key,
      contentAmount: size?.contentAmount ?? null,
      contentUnit: size?.contentUnit ?? null,
      checkedAt: this.now,
    });
  }

  /** The answers to save: new ones and changed or re-asked ones. */
  changes(): MemoEntry[] {
    return [...this.fresh.values()];
  }
}
