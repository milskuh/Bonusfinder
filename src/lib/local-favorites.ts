// src/lib/local-favorites.ts
// Favorites without an account: a list of product ids kept in the browser
// (localStorage key "cdb-favorites"), newest first. Signing in moves them to the
// account (POST /api/favorites/merge) and empties this list.
//
// The stored value carries a version, {"v":1,"ids":[...]}, so a later format can
// read an older one. Anything unreadable (broken JSON, another version, ids that
// aren't strings) reads as an empty list: favorites are a convenience, never a
// reason for the page to fail.
//
// Pure and DOM-free; the hook (src/hooks/use-local-favorites.ts) does the
// reading and writing. Listed on the privacy page.

export const LOCAL_FAVORITES_KEY = "cdb-favorites";
export const LOCAL_FAVORITES_VERSION = 1;
/** The most ids kept on one device, and the most one request may send. */
export const MAX_LOCAL_FAVORITES = 200;

/** A product id as Prisma makes them (cuid): a lowercase "c" and 24 more. */
const ID_RE = /^c[a-z0-9]{20,32}$/;
export const isProductId = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

/** The ids in a stored value; an empty list for anything unreadable. */
export function parseLocalFavorites(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as { v?: unknown; ids?: unknown };
    if (value?.v !== LOCAL_FAVORITES_VERSION || !Array.isArray(value.ids)) return [];
    return unique(value.ids.filter(isProductId)).slice(0, MAX_LOCAL_FAVORITES);
  } catch {
    return [];
  }
}

/** The value to store for these ids. */
export function serializeLocalFavorites(ids: readonly string[]): string {
  return JSON.stringify({ v: LOCAL_FAVORITES_VERSION, ids: unique(ids).slice(0, MAX_LOCAL_FAVORITES) });
}

export type AddResult = { ids: string[]; added: boolean; full: boolean };

/** Add an id at the front. A full list stays as it is (`full`); a known id moves nothing. */
export function addLocalFavorite(ids: readonly string[], id: string): AddResult {
  if (ids.includes(id)) return { ids: [...ids], added: false, full: false };
  if (ids.length >= MAX_LOCAL_FAVORITES) return { ids: [...ids], added: false, full: true };
  return { ids: [id, ...ids], added: true, full: false };
}

export function removeLocalFavorite(ids: readonly string[], id: string): string[] {
  return ids.filter((x) => x !== id);
}

/**
 * The ids to add to an account from this device: the local ones the account
 * doesn't have yet, newest first, no more than `max`.
 */
export function idsToMerge(local: readonly string[], account: readonly string[], max = MAX_LOCAL_FAVORITES): string[] {
  const have = new Set(account);
  return unique(local.filter(isProductId))
    .filter((id) => !have.has(id))
    .slice(0, max);
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}
