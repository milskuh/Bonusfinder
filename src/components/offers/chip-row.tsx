"use client";

// One row of filter chips that scrolls sideways instead of wrapping, so the
// sticky filter bar stays one chip tall. A fade marks each side that has more
// chips; from sm up (mouse users) an arrow on the fade pages the row, and the
// row can also be dragged sideways with the mouse (fingers swipe it natively).
// Keyboard users reach every chip with Tab (the browser scrolls it into view),
// so the arrows stay out of the tab order. The first active chip is brought into view
// when the selection changes, so /vis opens with "Vis" visible.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function ChipRow({
  children,
  label,
  activeKey,
  prevLabel,
  nextLabel,
  id,
  className = "",
}: {
  children: ReactNode;
  /** Accessible name of the chip group ("Categorieën"). */
  label: string;
  /** Changes whenever the selection does; the active chip is then scrolled into view. */
  activeKey: string;
  prevLabel: string;
  nextLabel: string;
  id?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ atStart: true, atEnd: true });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const atStart = el.scrollLeft <= 1;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    setEdges((prev) =>
      prev.atStart === atStart && prev.atEnd === atEnd ? prev : { atStart, atEnd },
    );
  }, []);

  // Scroll the first active chip into view if it's out of sight. Not when that
  // is the leading "Alle" chip: deselecting the last chip shouldn't yank the
  // row back to the start.
  const reveal = useCallback(() => {
    const el = ref.current;
    const chip = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !chip || chip === el.firstElementChild) return;
    const row = el.getBoundingClientRect();
    const box = chip.getBoundingClientRect();
    if (box.left >= row.left && box.right <= row.right) return;
    // Leave room for the fade on the left.
    el.scrollLeft += box.left - row.left - 48;
  }, []);

  // After every render too: a language switch changes the chips' widths.
  useEffect(update);
  useEffect(reveal, [activeKey, reveal]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.addEventListener("scroll", update, { passive: true });
    // Window resizes (and a language switch) change the row's width, which can
    // push the active chip back out of sight.
    const ro = new ResizeObserver(() => {
      update();
      reveal();
    });
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [update, reveal]);

  // Drag to scroll with the mouse (touch already scrolls natively). A press
  // only becomes a drag after it moves a few pixels, so a plain click still
  // toggles its chip; the click that ends a real drag is swallowed instead.
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    swallowClick.current = false;
    if (e.pointerType !== "mouse" || e.button !== 0 || !ref.current) return;
    drag.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const el = ref.current;
    if (!d || !el) return;
    const dx = e.clientX - d.x;
    if (!d.moved) {
      if (Math.abs(dx) < 5) return;
      d.moved = true;
      // Keep receiving moves when the pointer leaves the row mid-drag.
      el.setPointerCapture(e.pointerId);
      setDragging(true);
    }
    el.scrollLeft = d.left - dx;
  };

  const endDrag = () => {
    if (drag.current?.moved) swallowClick.current = true;
    drag.current = null;
    setDragging(false);
  };

  const page = (dir: 1 | -1) => {
    ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: "smooth" });
  };

  const edge = (side: "left" | "right") => {
    const left = side === "left";
    return (
      <div
        className={`pointer-events-none absolute inset-y-0 flex w-10 items-center from-[var(--surface-2)] from-40% to-transparent sm:w-14 ${
          left ? "left-0 justify-start bg-gradient-to-r" : "right-0 justify-end bg-gradient-to-l"
        }`}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onClick={() => page(left ? -1 : 1)}
          title={left ? prevLabel : nextLabel}
          className="pointer-events-auto hidden size-8 place-items-center rounded-full border border-border bg-card text-foreground shadow-sm transition hover:border-foreground/40 sm:grid"
        >
          {left ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
      </div>
    );
  };

  return (
    <div className={`relative ${className}`}>
      {/* py-1/-my-1: room inside the scroll box for a focus ring or the active
          chip's shadow, which overflow would otherwise clip. */}
      <div
        ref={ref}
        id={id}
        role="group"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        // Store logos are images; don't let the browser start an image drag.
        onDragStart={(e) => e.preventDefault()}
        className={`-my-1 flex gap-2 overflow-x-auto py-1 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
          dragging ? "cursor-grabbing [&_*]:cursor-grabbing" : "cursor-grab"
        }`}
      >
        {children}
      </div>
      {!edges.atStart && edge("left")}
      {!edges.atEnd && edge("right")}
    </div>
  );
}
