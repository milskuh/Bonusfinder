"use client";

// On sign-in, move what this browser kept while signed out to the account and
// empty it there: the favorites (POST /api/favorites/merge) and the basket
// (POST /api/basket/merge). Once per sign-in; when a request fails the list
// stays, and the next page load tries again. Renders nothing.
import { useEffect, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { useQueryClient } from "@tanstack/react-query";
import { useLang } from "@/components/language-provider";
import { showNotice } from "@/components/notice";
import { clearLocalFavorites, readLocalFavoriteIds, useLocalFavoriteIds } from "@/hooks/use-local-favorites";
import { clearLocalBasket, readLocalBasketLines, useLocalBasketLines } from "@/hooks/use-local-basket";
import type { TKey } from "@/lib/i18n";

/** Send `body` to `url` once while signed in and `pending`; on success clear, refresh `scope` and tell. */
function useMergeOnSignIn(opts: {
  pending: boolean;
  url: string;
  body: () => unknown;
  clear: () => void;
  scope: string;
  merged: TKey;
}) {
  const { isSignedIn } = useAuth();
  const qc = useQueryClient();
  const { t } = useLang();
  const busy = useRef(false);
  const { pending, url, body, clear, scope, merged } = opts;

  useEffect(() => {
    if (!isSignedIn || !pending || busy.current) return;
    busy.current = true;
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body()) })
      .then(async (res) => {
        if (!res.ok) return;
        const { added = 0, raised = 0 } = (await res.json()) as { added?: number; raised?: number };
        clear();
        await qc.invalidateQueries({ queryKey: [scope] });
        if (added + raised > 0) showNotice({ text: t(merged) });
      })
      .catch(() => {
        // Offline or blocked: the list stays and is sent on the next load.
      })
      .finally(() => {
        busy.current = false;
      });
  }, [isSignedIn, pending, url, body, clear, scope, merged, qc, t]);
}

const favoritesBody = () => ({ ids: readLocalFavoriteIds() });
const basketBody = () => ({ items: readLocalBasketLines() });

export function LocalMerge() {
  const favorites = useLocalFavoriteIds();
  const basket = useLocalBasketLines();
  useMergeOnSignIn({
    pending: favorites.length > 0,
    url: "/api/favorites/merge",
    body: favoritesBody,
    clear: clearLocalFavorites,
    scope: "favorites",
    merged: "fav.merged",
  });
  useMergeOnSignIn({
    pending: basket.length > 0,
    url: "/api/basket/merge",
    body: basketBody,
    clear: clearLocalBasket,
    scope: "basket",
    merged: "basket.merged",
  });
  return null;
}
