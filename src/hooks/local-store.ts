"use client";

// A small store over one localStorage key, for what a signed-out visitor keeps
// in the browser (favorites: use-local-favorites.ts, basket: use-local-basket.ts).
// Every component sees the same value, and a change in another tab arrives
// through the `storage` event. Reading or writing can fail (private mode,
// storage full, blocked): then the value is simply empty or unchanged.
import { useSyncExternalStore } from "react";

export interface LocalStore<T> {
  /** The stored value; the same object until the stored text changes. Empty on the server. */
  use(): T;
  /** Read once, outside React. */
  read(): T;
  /** Store a value; an empty one removes the key. */
  write(value: T): void;
}

export function createLocalStore<T>(options: {
  key: string;
  parse: (raw: string | null) => T;
  serialize: (value: T) => string;
  isEmpty: (value: T) => boolean;
  empty: T;
}): LocalStore<T> {
  const { key, parse, serialize, isEmpty, empty } = options;
  const listeners = new Set<() => void>();
  let cache: { raw: string | null; value: T } | null = null;

  const readRaw = (): string | null => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  const read = (): T => {
    const raw = readRaw();
    if (!cache || cache.raw !== raw) cache = { raw, value: parse(raw) };
    return cache.value;
  };

  const write = (value: T): void => {
    try {
      if (isEmpty(value)) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, serialize(value));
    } catch {
      // Storage blocked or full: nothing saved, nothing else to do.
    }
    listeners.forEach((l) => l());
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === key) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  };

  return {
    use: () => useSyncExternalStore(subscribe, read, () => empty),
    read,
    write,
  };
}
