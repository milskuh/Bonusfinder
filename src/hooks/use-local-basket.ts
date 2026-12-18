"use client";

// The basket kept in this browser when signed out (src/lib/local-basket.ts),
// over the shared local store (local-store.ts).
import {
  LOCAL_BASKET_KEY,
  addLocalBasketLine,
  parseLocalBasket,
  removeLocalBasketLine,
  serializeLocalBasket,
  setLocalBasketQuantity,
  type AddLineResult,
  type LocalBasketLine,
} from "@/lib/local-basket";
import { createLocalStore } from "./local-store";

const EMPTY: LocalBasketLine[] = [];
const store = createLocalStore<LocalBasketLine[]>({
  key: LOCAL_BASKET_KEY,
  parse: parseLocalBasket,
  serialize: serializeLocalBasket,
  isEmpty: (lines) => lines.length === 0,
  empty: EMPTY,
});

/** This browser's basket, in the order added. Empty on the server and before hydration. */
export function useLocalBasketLines(): LocalBasketLine[] {
  return store.use();
}

export function addLocalBasketProduct(productId: string): AddLineResult {
  const result = addLocalBasketLine(store.read(), productId);
  if (result.added) store.write(result.lines);
  return result;
}

export function setLocalBasketProductQuantity(productId: string, quantity: number): void {
  store.write(setLocalBasketQuantity(store.read(), productId, quantity));
}

export function removeLocalBasketProduct(productId: string): void {
  store.write(removeLocalBasketLine(store.read(), productId));
}

/** Read once, outside React (the merge on sign-in). */
export function readLocalBasketLines(): LocalBasketLine[] {
  return store.read();
}

export function clearLocalBasket(): void {
  store.write([]);
}
