"use client";

// The basket, with an account on the server (/api/basket) and without one in
// this browser (use-local-basket.ts). Components don't need to know which: the
// same hooks serve both. Signing in moves the browser's basket to the account
// (components/local-merge.tsx).
import { useMemo } from "react";
import { useAuth } from "@clerk/nextjs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLang } from "@/components/language-provider";
import { showNotice } from "@/components/notice";
import {
  addLocalBasketProduct,
  removeLocalBasketProduct,
  setLocalBasketProductQuantity,
  useLocalBasketLines,
} from "@/hooks/use-local-basket";
import { setOf, useProductLookup } from "@/hooks/use-product-lookup";
import type { LocalBasketLine } from "@/lib/local-basket";
import type { OptimizeBasketResult } from "@/lib/queries/basket";

const IDS_KEY = ["basket", "ids"] as const;
const LIST_KEY = ["basket", "list"] as const;
const OPTIMIZE_KEY = ["basket", "optimize"] as const;

// A basket line as serialized by GET /api/basket. Pricing is intentionally NOT
// here — it comes from the optimize endpoint (useOptimizeBasket).
export type BasketListItem = {
  id: string;
  productId: string;
  quantity: number;
  createdAt: string;
  product: {
    id: string;
    name: string;
    nameEn: string | null;
    nameBrand?: string | null;
    brand: string | null;
    imageUrl: string | null;
  };
};

async function fetchBasket(): Promise<{ items: BasketListItem[] }> {
  const res = await fetch("/api/basket");
  if (res.status === 401) return { items: [] };
  if (!res.ok) throw new Error(`Kon mandje niet laden (${res.status})`);
  return res.json();
}

async function fetchBasketIds(): Promise<string[]> {
  const { items } = await fetchBasket();
  return items.map((i) => i.productId);
}

/** Signed in: the stored basket. Signed out: the lines from this browser. */
async function optimizeBasketRequest(lines?: readonly LocalBasketLine[]): Promise<OptimizeBasketResult> {
  const res = await fetch(
    "/api/basket/optimize",
    lines
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: lines }),
        }
      : { method: "POST" },
  );
  if (!res.ok) throw new Error(`Kon mandje niet optimaliseren (${res.status})`);
  return res.json();
}

async function mutateBasket(
  method: "POST" | "PUT" | "DELETE",
  body: Record<string, unknown>,
): Promise<void> {
  const res = await fetch("/api/basket", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Mandje bijwerken mislukt (${res.status})`);
}

const idsCache = new WeakMap<readonly LocalBasketLine[], string[]>();
/** The product ids of the local basket, one array per stored basket. */
function idsOf(lines: readonly LocalBasketLine[]): string[] {
  let ids = idsCache.get(lines);
  if (!ids) idsCache.set(lines, (ids = lines.map((l) => l.productId)));
  return ids;
}

/** Set of productIds in the basket: the account's when signed in, else this browser's. */
export function useBasketIds(): { data: Set<string> | undefined } {
  const { isSignedIn } = useAuth();
  const local = useLocalBasketLines();
  const account = useQuery({
    queryKey: IDS_KEY,
    queryFn: fetchBasketIds,
    enabled: !!isSignedIn,
    select: (ids) => new Set(ids),
  });
  const localSet = setOf(idsOf(local));
  return isSignedIn ? { data: account.data } : { data: localSet };
}

/**
 * Full basket list for the basket page: the account's when signed in, else this
 * browser's lines with their products (POST /api/products/lookup).
 */
export function useBasket() {
  const { isSignedIn } = useAuth();
  const account = useQuery({
    queryKey: LIST_KEY,
    queryFn: fetchBasket,
    enabled: !!isSignedIn,
  });
  const lines = useLocalBasketLines();
  const local = useProductLookup("basket", idsOf(lines));
  const localData = useMemo(() => {
    if (!local.items) return undefined;
    const byId = new Map(local.items.map((item) => [item.productId, item.product]));
    const items: BasketListItem[] = lines.flatMap((l) => {
      const product = byId.get(l.productId);
      return product ? [{ id: l.productId, productId: l.productId, quantity: l.quantity, createdAt: "", product }] : [];
    });
    return { items };
  }, [local.items, lines]);

  if (isSignedIn) return account;
  return { data: localData, isPending: local.isPending, isError: local.isError, error: local.error };
}

/** The optimiser result for the current basket (refetched when the basket changes). */
export function useOptimizeBasket() {
  const { isSignedIn, isLoaded } = useAuth();
  const lines = useLocalBasketLines();
  const account = useQuery({
    queryKey: OPTIMIZE_KEY,
    queryFn: () => optimizeBasketRequest(),
    enabled: !!isSignedIn,
  });
  const local = useQuery({
    queryKey: [...OPTIMIZE_KEY, "local", lines],
    queryFn: () => optimizeBasketRequest(lines),
    enabled: isLoaded && !isSignedIn && lines.length > 0,
    // Keep the last result on screen while a changed quantity is priced.
    placeholderData: (prev) => prev,
  });
  return isSignedIn ? account : local;
}

/** Signed out: add to this browser's basket, with a notice that it is kept on this device only. */
function addLocally(productId: string, t: ReturnType<typeof useLang>["t"]) {
  const result = addLocalBasketProduct(productId);
  if (result.full) showNotice({ text: t("basket.localFull") });
  else if (result.added) {
    const onBasket = typeof window !== "undefined" && window.location.pathname === "/basket";
    showNotice({
      text: t("fav.savedLocal"),
      link: onBasket ? undefined : { href: "/basket", label: t("basket.view") },
    });
  }
}

/** Toggle a product in/out of the basket: on the account (optimistic) or in this browser. */
export function useToggleBasketItem() {
  const { isSignedIn } = useAuth();
  const { t } = useLang();
  const account = useAccountToggle();
  if (isSignedIn) return account;
  return {
    mutate: ({ productId, add }: { productId: string; add: boolean }) =>
      add ? addLocally(productId, t) : removeLocalBasketProduct(productId),
  };
}

function useAccountToggle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, add }: { productId: string; add: boolean }) =>
      add ? mutateBasket("POST", { productId }) : mutateBasket("DELETE", { productId }),
    onMutate: async ({ productId, add }) => {
      await qc.cancelQueries({ queryKey: IDS_KEY });
      const prev = qc.getQueryData<string[]>(IDS_KEY);
      qc.setQueryData<string[]>(IDS_KEY, (old = []) =>
        add ? [...new Set([...old, productId])] : old.filter((id) => id !== productId),
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(IDS_KEY, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["basket"] }),
  });
}

/** Set a line's quantity: on the account (optimistic) or in this browser. */
export function useUpdateBasketQuantity() {
  const { isSignedIn } = useAuth();
  const account = useAccountQuantity();
  if (isSignedIn) return account;
  return {
    mutate: ({ productId, quantity }: { productId: string; quantity: number }) =>
      setLocalBasketProductQuantity(productId, quantity),
  };
}

function useAccountQuantity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, quantity }: { productId: string; quantity: number }) =>
      mutateBasket("PUT", { productId, quantity }),
    onMutate: async ({ productId, quantity }) => {
      await qc.cancelQueries({ queryKey: LIST_KEY });
      const prev = qc.getQueryData<{ items: BasketListItem[] }>(LIST_KEY);
      qc.setQueryData<{ items: BasketListItem[] }>(LIST_KEY, (old) =>
        old
          ? { items: old.items.map((i) => (i.productId === productId ? { ...i, quantity } : i)) }
          : old,
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(LIST_KEY, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["basket"] }),
  });
}

/** Remove a line: on the account (optimistic list and id set) or in this browser. */
export function useRemoveBasketItem() {
  const { isSignedIn } = useAuth();
  const account = useAccountRemove();
  if (isSignedIn) return account;
  return { mutate: (productId: string) => removeLocalBasketProduct(productId) };
}

function useAccountRemove() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (productId: string) => mutateBasket("DELETE", { productId }),
    onMutate: async (productId) => {
      await qc.cancelQueries({ queryKey: LIST_KEY });
      await qc.cancelQueries({ queryKey: IDS_KEY });
      const prevList = qc.getQueryData<{ items: BasketListItem[] }>(LIST_KEY);
      const prevIds = qc.getQueryData<string[]>(IDS_KEY);
      qc.setQueryData<{ items: BasketListItem[] }>(LIST_KEY, (old) =>
        old ? { items: old.items.filter((i) => i.productId !== productId) } : old,
      );
      qc.setQueryData<string[]>(IDS_KEY, (old = []) => old.filter((id) => id !== productId));
      return { prevList, prevIds };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevList) qc.setQueryData(LIST_KEY, ctx.prevList);
      if (ctx?.prevIds) qc.setQueryData(IDS_KEY, ctx.prevIds);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["basket"] }),
  });
}
