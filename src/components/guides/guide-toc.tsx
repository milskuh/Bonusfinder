"use client";
// src/components/guides/guide-toc.tsx
// Jump navigation for a Bespaargids post: its H2s (and the FAQ) as links, with
// the section being read marked. From lg up a column beside the article that
// stays in view; below lg an "Inhoud" button that appears once the list at the
// top of the article has scrolled away, and opens the same list. Both are
// rendered on the server too, so the links work without JavaScript; only the
// marking and the button need it.
import { useEffect, useRef, useState } from "react";
import { List, X } from "lucide-react";

export interface TocEntry {
  id: string;
  text: string;
}

/**
 * The id of the section being read: the last heading that has reached the top
 * quarter of the window (a heading jumped to sits there, at its scroll-margin),
 * or the last one when the page is scrolled to the end.
 */
function useActiveSection(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join("\n");
  useEffect(() => {
    const list = key.split("\n");
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = Math.min(160, window.innerHeight / 4);
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      let current: string | null = null;
      for (const id of list) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      setActive(atEnd && current ? list[list.length - 1] : current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [key]);
  return active;
}

function TocList({
  items,
  active,
  onNavigate,
}: {
  items: TocEntry[];
  active: string | null;
  onNavigate?: () => void;
}) {
  return (
    <ol className="space-y-0.5 text-sm">
      {items.map((t) => {
        const current = t.id === active;
        return (
          <li key={t.id}>
            <a
              href={`#${t.id}`}
              onClick={onNavigate}
              aria-current={current ? "location" : undefined}
              className={`block border-l-2 py-1.5 pl-3 leading-snug transition-colors ${
                current
                  ? "border-brand font-medium text-foreground dark:border-brand-light"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
              }`}
            >
              {t.text}
            </a>
          </li>
        );
      })}
    </ol>
  );
}

/** Beside the article from lg up: stays in view while the article scrolls. */
export function GuideTocSidebar({ items }: { items: TocEntry[] }) {
  const active = useActiveSection(items.map((t) => t.id));
  return (
    <nav
      aria-labelledby="toc-side-title"
      className="sticky top-6 max-h-[calc(100vh-3rem-var(--cookie-banner-height,0px))] overflow-y-auto pb-6"
    >
      <p id="toc-side-title" className="mb-3 pl-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        In dit artikel
      </p>
      <TocList items={items} active={active} />
    </nav>
  );
}

/**
 * Below lg: a button in the corner that opens the list, shown once the element
 * `anchorId` (the list at the top of the article) has scrolled out of view.
 */
export function GuideTocButton({ items, anchorId }: { items: TocEntry[]; anchorId: string }) {
  const active = useActiveSection(items.map((t) => t.id));
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const anchor = document.getElementById(anchorId);
    if (!anchor) return;
    const io = new IntersectionObserver(([e]) => setShown(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(anchor);
    return () => io.disconnect();
  }, [anchorId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  if (!shown && !open) return null;
  return (
    // Above the cookie banner while that is on screen (it sets the variable).
    <div ref={box} className="fixed bottom-[calc(1rem+var(--cookie-banner-height,0px))] right-4 z-30 lg:hidden">
      {open && (
        <nav
          id="toc-popover"
          aria-label="Inhoud van dit artikel"
          className="absolute bottom-full right-0 mb-2 max-h-[60vh] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border bg-background p-3 shadow-lg"
        >
          <TocList items={items} active={active} onNavigate={() => setOpen(false)} />
        </nav>
      )}
      <button
        type="button"
        aria-expanded={open}
        aria-controls="toc-popover"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 rounded-full border bg-background px-4 py-2.5 text-sm font-medium text-foreground shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {open ? <X aria-hidden className="size-4" /> : <List aria-hidden className="size-4" />}
        Inhoud
      </button>
    </div>
  );
}
