"use client";

// A short message at the bottom of the screen ("Bewaard op dit apparaat …"),
// read out by screen readers (role="status"). One at a time; it goes after a
// few seconds or on its close button. No library: one host in the layout
// (<NoticeHost/>) and `showNotice()` from anywhere on the client.
import { useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useLang } from "@/components/language-provider";

export interface Notice {
  text: string;
  /** An optional link after the text, e.g. to the favorites page. */
  link?: { href: string; label: string };
}

const SHOW_MS = 6000;
let current: (Notice & { id: number }) | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showNotice(notice: Notice): void {
  current = { ...notice, id: nextId++ };
  emit();
}

function hide(id: number): void {
  if (current?.id !== id) return;
  current = null;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function NoticeHost() {
  const { t } = useLang();
  const notice = useSyncExternalStore(subscribe, () => current, () => null);
  // Kept mounted, so screen readers announce a change in a live region that already exists.
  const [shown, setShown] = useState<typeof current>(null);

  useEffect(() => {
    setShown(notice);
    if (!notice) return;
    const timer = setTimeout(() => hide(notice.id), SHOW_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4"
    >
      {shown && (
        <div className="pointer-events-auto flex max-w-md items-start gap-3 rounded-lg border bg-background px-4 py-3 text-sm shadow-lg">
          <p>
            {shown.text}
            {shown.link && (
              <>
                {" "}
                <a href={shown.link.href} className="font-medium underline underline-offset-2">
                  {shown.link.label}
                </a>
              </>
            )}
          </p>
          <button
            onClick={() => hide(shown.id)}
            aria-label={t("notice.close")}
            className="-m-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
