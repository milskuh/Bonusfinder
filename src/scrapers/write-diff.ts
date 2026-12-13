// src/scrapers/write-diff.ts
// What a re-scrape actually changes, so persist.ts writes only that.
//
// Most of a run is the same ad as six hours earlier: before this, every product
// and every running offer was written again with the values it already had, one
// query at a time. From CI (GitHub's runners, far from the database) that came to
// ~0.9 s an offer and ~22 of the nightly run's 26 minutes (Dec 2026).
//
// The comparison leans towards writing: a stored value it does not know (a field
// the query didn't load) or cannot read counts as different, so the worst a gap
// here can do is an unneeded write, never a skipped change.

/** A value as Prisma returns it: Decimal columns come back as objects. */
type Stored = unknown;

/** Decimal (Prisma.Decimal / decimal.js) → number; other values unchanged. */
function plain(v: Stored): unknown {
  if (v != null && typeof v === "object" && !(v instanceof Date) && typeof (v as { toNumber?: unknown }).toNumber === "function") {
    return (v as { toNumber: () => number }).toNumber();
  }
  return v;
}

/**
 * Whether writing `next` would leave `stored` as it is. `undefined` is Prisma's
 * "leave this column alone", so it never counts as a change.
 */
export function sameValue(stored: Stored, next: unknown): boolean {
  if (next === undefined) return true;
  if (stored === undefined) return false; // not loaded: write
  const a = plain(stored);
  if (a === null || next === null) return a === next;
  if (a instanceof Date || next instanceof Date) {
    return a instanceof Date && next instanceof Date && a.getTime() === next.getTime();
  }
  if (typeof next === "number") return typeof a === "number" && a === next;
  return a === next;
}

/**
 * The fields of `data` that differ from `stored`, or null when none do. Fields
 * left `undefined` in `data` are not part of the write.
 */
export function changedFields<T extends Record<string, unknown>>(
  stored: Record<string, Stored>,
  data: T,
): Partial<T> | null {
  const out: Partial<T> = {};
  let any = false;
  for (const k of Object.keys(data) as (keyof T & string)[]) {
    if (data[k] === undefined || sameValue(stored[k], data[k])) continue;
    out[k] = data[k];
    any = true;
  }
  return any ? out : null;
}
