// src/lib/local-basket.ts
// The basket without an account: product ids with a quantity, kept in the
// browser (localStorage key "cdb-basket") in the order they were added, like the
// account's basket. Signing in moves the lines to the account (POST
// /api/basket/merge, the higher quantity wins) and empties this list.
//
// The stored value carries a version, {"v":1,"items":[{"id":"…","q":2}]}.
// Anything unreadable reads as an empty basket. Pure and DOM-free; the hook
// (src/hooks/use-local-basket.ts) does the reading and writing. Listed on the
// privacy page. Same pattern as local-favorites.ts.
import { isProductId } from "./local-favorites";
import { BASKET_LINES_MAX, QUANTITY_MAX } from "./validation/basket";

export const LOCAL_BASKET_KEY = "cdb-basket";
export const LOCAL_BASKET_VERSION = 1;
export { BASKET_LINES_MAX };

export interface LocalBasketLine {
  productId: string;
  quantity: number;
}

/** A whole number from 1 to QUANTITY_MAX, or null for anything else. */
function quantityOf(q: unknown): number | null {
  if (typeof q !== "number" || !Number.isFinite(q)) return null;
  const n = Math.floor(q);
  return n < 1 ? null : Math.min(n, QUANTITY_MAX);
}

/** The lines in a stored value; an empty basket for anything unreadable. */
export function parseLocalBasket(raw: string | null | undefined): LocalBasketLine[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as { v?: unknown; items?: unknown };
    if (value?.v !== LOCAL_BASKET_VERSION || !Array.isArray(value.items)) return [];
    const lines: LocalBasketLine[] = [];
    const seen = new Set<string>();
    for (const item of value.items as Array<{ id?: unknown; q?: unknown }>) {
      const quantity = quantityOf(item?.q);
      if (!isProductId(item?.id) || quantity === null || seen.has(item.id)) continue;
      seen.add(item.id);
      lines.push({ productId: item.id, quantity });
      if (lines.length === BASKET_LINES_MAX) break;
    }
    return lines;
  } catch {
    return [];
  }
}

/** The value to store for these lines. */
export function serializeLocalBasket(lines: readonly LocalBasketLine[]): string {
  return JSON.stringify({
    v: LOCAL_BASKET_VERSION,
    items: lines.slice(0, BASKET_LINES_MAX).map((l) => ({ id: l.productId, q: l.quantity })),
  });
}

export type AddLineResult = { lines: LocalBasketLine[]; added: boolean; full: boolean };

/** Add a product at the end with quantity 1. A full basket stays as it is (`full`); a known product changes nothing. */
export function addLocalBasketLine(lines: readonly LocalBasketLine[], productId: string): AddLineResult {
  if (lines.some((l) => l.productId === productId)) return { lines: [...lines], added: false, full: false };
  if (lines.length >= BASKET_LINES_MAX) return { lines: [...lines], added: false, full: true };
  return { lines: [...lines, { productId, quantity: 1 }], added: true, full: false };
}

/** Set a line's quantity (kept from 1 to QUANTITY_MAX). An unknown product changes nothing. */
export function setLocalBasketQuantity(
  lines: readonly LocalBasketLine[],
  productId: string,
  quantity: number,
): LocalBasketLine[] {
  const q = quantityOf(quantity) ?? 1;
  return lines.map((l) => (l.productId === productId ? { ...l, quantity: q } : l));
}

export function removeLocalBasketLine(lines: readonly LocalBasketLine[], productId: string): LocalBasketLine[] {
  return lines.filter((l) => l.productId !== productId);
}

/**
 * What moving this device's basket to an account writes: a new line for each
 * product the account lacks, and a higher quantity where this device has more
 * of one. Where the account has as many or more, it stays. At most `max` lines.
 */
export function basketMergePlan(
  local: readonly LocalBasketLine[],
  account: readonly LocalBasketLine[],
  max = BASKET_LINES_MAX,
): { create: LocalBasketLine[]; update: LocalBasketLine[] } {
  const have = new Map(account.map((l) => [l.productId, l.quantity]));
  const create: LocalBasketLine[] = [];
  const update: LocalBasketLine[] = [];
  const seen = new Set<string>();
  for (const line of local.slice(0, max)) {
    const quantity = quantityOf(line.quantity);
    if (!isProductId(line.productId) || quantity === null || seen.has(line.productId)) continue;
    seen.add(line.productId);
    const current = have.get(line.productId);
    if (current === undefined) create.push({ productId: line.productId, quantity });
    else if (quantity > current) update.push({ productId: line.productId, quantity });
  }
  return { create, update };
}
