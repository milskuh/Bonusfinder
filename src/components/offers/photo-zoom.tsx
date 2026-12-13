"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * A bigger look at a card's product photo, so pack sizes ("16 of 48 pads") can
 * be told apart. With a mouse, resting on the photo shows a larger copy beside
 * the card; a click or tap (phones have no hover) opens it full-screen.
 *
 * Renders a transparent button over the photo. Put it before the card's
 * overlays (store logo, favourite, basket) so those stay on top and clickable.
 */

/** Wait before the hover preview appears, so moving the mouse across the grid doesn't flash it. */
const HOVER_DELAY_MS = 250;
const GAP = 12;
const EDGE = 8;

type Spot = { left: number; top: number; size: number };

/** Where the preview goes: beside the photo (right, else left), or over it when neither side has room. */
function spotFor(rect: DOMRect): Spot {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const size = Math.min(Math.max(rect.width * 2.2, 280), 440, vh - 2 * EDGE);
  const top = Math.min(Math.max(rect.top + rect.height / 2 - size / 2, EDGE), vh - size - EDGE);
  if (rect.right + GAP + size <= vw - EDGE) return { left: rect.right + GAP, top, size };
  if (rect.left - GAP - size >= EDGE) return { left: rect.left - GAP - size, top, size };
  const left = Math.min(Math.max(rect.left + rect.width / 2 - size / 2, EDGE), vw - size - EDGE);
  return { left, top, size };
}

export function PhotoZoom({
  src,
  alt,
  label,
  closeLabel,
}: {
  src: string;
  alt: string;
  /** Accessible name of the button over the photo ("Foto vergroten: Senseo koffiepads"). */
  label: string;
  closeLabel: string;
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [open, setOpen] = useState(false);

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setSpot(null);
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // A preview pinned to where the card was is wrong once the page moves.
  useEffect(() => {
    if (!spot) return;
    window.addEventListener("scroll", cancel, { passive: true, capture: true });
    window.addEventListener("resize", cancel);
    return () => {
      window.removeEventListener("scroll", cancel, { capture: true });
      window.removeEventListener("resize", cancel);
    };
  }, [spot, cancel]);

  // Full-screen view: Escape closes, the page behind doesn't scroll, focus goes
  // to the close button and back to the photo afterwards.
  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      trigger?.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        className="absolute inset-0 cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand"
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse" || open) return;
          const el = e.currentTarget;
          timer.current = setTimeout(() => setSpot(spotFor(el.getBoundingClientRect())), HOVER_DELAY_MS);
        }}
        onPointerLeave={cancel}
        onClick={() => {
          cancel();
          setOpen(true);
        }}
      />

      {spot &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed z-[60] overflow-hidden rounded-2xl bg-gradient-to-br from-neutral-50 to-neutral-100 shadow-2xl ring-1 ring-black/10 motion-safe:animate-[photo-zoom-in_150ms_ease-out]"
            style={{ left: spot.left, top: spot.top, width: spot.size, height: spot.size }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" className="h-full w-full object-contain p-4" />
          </div>,
          document.body,
        )}

      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={alt}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 motion-safe:animate-[photo-zoom-fade_150ms_ease-out]"
            onClick={() => setOpen(false)}
          >
            <button
              ref={closeRef}
              type="button"
              aria-label={closeLabel}
              className="absolute top-3 right-3 grid size-10 place-items-center rounded-full bg-white/90 text-neutral-900 shadow-md hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              onClick={() => setOpen(false)}
            >
              <X className="size-5" aria-hidden />
            </button>
            <div className="w-full max-w-[min(92vw,640px)] overflow-hidden rounded-2xl bg-gradient-to-br from-neutral-50 to-neutral-100 shadow-2xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={alt} className="aspect-square max-h-[85vh] w-full object-contain p-4 sm:p-8" />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
