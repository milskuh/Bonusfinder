"use client";

// On sign-in, move the favorites kept in this browser to the account and empty
// the browser's list (POST /api/favorites/merge). Once per sign-in; when the
// request fails the list stays, and the next page load tries again. Renders
// nothing.
import { useEffect, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { useQueryClient } from "@tanstack/react-query";
import { useLang } from "@/components/language-provider";
import { showNotice } from "@/components/notice";
import { clearLocalFavorites, readLocalFavoriteIds, useLocalFavoriteIds } from "@/hooks/use-local-favorites";

export function FavoritesMerge() {
  const { isSignedIn, userId } = useAuth();
  const local = useLocalFavoriteIds();
  const qc = useQueryClient();
  const { t } = useLang();
  const busy = useRef(false);

  useEffect(() => {
    if (!isSignedIn || local.length === 0 || busy.current) return;
    busy.current = true;
    const ids = readLocalFavoriteIds();
    fetch("/api/favorites/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const { added } = (await res.json()) as { added: number };
        clearLocalFavorites();
        await qc.invalidateQueries({ queryKey: ["favorites"] });
        if (added > 0) showNotice({ text: t("fav.merged") });
      })
      .catch(() => {
        // Offline or blocked: the list stays and is sent on the next load.
      })
      .finally(() => {
        busy.current = false;
      });
  }, [isSignedIn, userId, local, qc, t]);

  return null;
}
