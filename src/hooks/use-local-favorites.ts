"use client";

// The favorites kept in this browser when signed out (src/lib/local-favorites.ts),
// over the shared local store (local-store.ts).
import {
  LOCAL_FAVORITES_KEY,
  addLocalFavorite,
  parseLocalFavorites,
  removeLocalFavorite,
  serializeLocalFavorites,
  type AddResult,
} from "@/lib/local-favorites";
import { createLocalStore } from "./local-store";

const EMPTY: string[] = [];
const store = createLocalStore<string[]>({
  key: LOCAL_FAVORITES_KEY,
  parse: parseLocalFavorites,
  serialize: serializeLocalFavorites,
  isEmpty: (ids) => ids.length === 0,
  empty: EMPTY,
});

/** This browser's favorites, newest first. Empty on the server and before hydration. */
export function useLocalFavoriteIds(): string[] {
  return store.use();
}

export function addLocalFavoriteId(id: string): AddResult {
  const result = addLocalFavorite(store.read(), id);
  if (result.added) store.write(result.ids);
  return result;
}

export function removeLocalFavoriteId(id: string): void {
  store.write(removeLocalFavorite(store.read(), id));
}

/** Read once, outside React (the merge on sign-in). */
export function readLocalFavoriteIds(): string[] {
  return store.read();
}

export function clearLocalFavorites(): void {
  store.write([]);
}
