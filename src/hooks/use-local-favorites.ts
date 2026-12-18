"use client";

// The favorites kept in this browser when signed out (src/lib/local-favorites.ts),
// as a small store over localStorage: every component sees the same list, and a
// change in another tab arrives through the `storage` event. Reading or writing
// can fail (private mode, storage full, blocked): then the list is simply empty
// or unchanged.
import { useSyncExternalStore } from "react";
import {
  LOCAL_FAVORITES_KEY,
  addLocalFavorite,
  parseLocalFavorites,
  removeLocalFavorite,
  serializeLocalFavorites,
  type AddResult,
} from "@/lib/local-favorites";

const EMPTY: string[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; ids: string[] } | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(LOCAL_FAVORITES_KEY);
  } catch {
    return null;
  }
}

/** The stored ids; the same array until the stored value changes. */
function snapshot(): string[] {
  const raw = readRaw();
  if (!cache || cache.raw !== raw) cache = { raw, ids: parseLocalFavorites(raw) };
  return cache.ids;
}

function write(ids: string[]): void {
  try {
    if (ids.length === 0) window.localStorage.removeItem(LOCAL_FAVORITES_KEY);
    else window.localStorage.setItem(LOCAL_FAVORITES_KEY, serializeLocalFavorites(ids));
  } catch {
    // Storage blocked or full: nothing saved, nothing else to do.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === LOCAL_FAVORITES_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** This browser's favorites, newest first. Empty on the server and before hydration. */
export function useLocalFavoriteIds(): string[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

export function addLocalFavoriteId(id: string): AddResult {
  const result = addLocalFavorite(snapshot(), id);
  if (result.added) write(result.ids);
  return result;
}

export function removeLocalFavoriteId(id: string): void {
  write(removeLocalFavorite(snapshot(), id));
}

/** Read once, outside React (the merge on sign-in). */
export function readLocalFavoriteIds(): string[] {
  return snapshot();
}

export function clearLocalFavorites(): void {
  write([]);
}
