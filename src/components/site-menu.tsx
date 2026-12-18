"use client";

// Main navigation in the header: every supermarket page (/albert-heijn …) and
// every category page (/alcohol …), plus the overview. Desktop shows two
// dropdowns (open on hover with a mouse, on click/tap/Enter otherwise), mobile
// a menu button with the same links. The links are always in
// the HTML (the panels are only hidden), so crawlers find every page from any
// page. Links don't prefetch: a burst of page prefetches overloads the database.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";
import { useLang } from "@/components/language-provider";
import { categoryLabel } from "@/lib/categories";
import {
  CATEGORY_PAGES,
  STORE_PAGES,
  categoryPath,
  storePath,
} from "@/lib/seo";
import { GUIDES } from "@/lib/guides/config";

/** Store logos in /public/logos, by database slug. */
export const STORE_LOGOS: Record<string, string> = {
  ah: "/logos/ah.svg",
  jumbo: "/logos/jumbo.png",
  lidl: "/logos/lidl.svg",
  aldi: "/logos/aldi.svg",
  dirk: "/logos/dirk.svg",
  plus: "/logos/plus.svg",
  hoogvliet: "/logos/hoogvliet.png",
  dekamarkt: "/logos/deka.png",
  gall: "/logos/gall.jpg",
};

const TEXT = {
  nl: {
    nav: "Hoofdmenu",
    stores: "Supermarkten",
    categories: "Categorieën",
    all: "Alle aanbiedingen",
    allStores: "Alle supermarkten en categorieën",
    menu: "Menu",
    close: "Menu sluiten",
  },
  en: {
    nav: "Main menu",
    stores: "Supermarkets",
    categories: "Categories",
    all: "All deals",
    allStores: "All supermarkets and categories",
    menu: "Menu",
    close: "Close menu",
  },
} as const;

type Panel = "stores" | "categories" | null;

/** How long a hover-opened dropdown stays after the mouse leaves it. */
const HOVER_CLOSE_MS = 150;

/** A real mouse (or trackpad) that can hover; touch screens keep tap-to-open. */
const canHover = () =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

const linkClass =
  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-accent";

function StoreLinks({ onPick }: { onPick: () => void }) {
  const { locale } = useLang();
  return (
    <ul className="grid grid-cols-1 gap-0.5 sm:grid-cols-3">
      {STORE_PAGES.map((s) => (
        <li key={s.urlSlug}>
          <Link
            href={storePath(s)}
            prefetch={false}
            onClick={onPick}
            className={linkClass}
          >
            {STORE_LOGOS[s.dbSlug] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={STORE_LOGOS[s.dbSlug]}
                alt=""
                width={24}
                height={24}
                loading="lazy"
                className="h-6 w-6 shrink-0 rounded-md bg-white object-contain p-0.5 ring-1 ring-border"
              />
            )}
            <span>
              {s.name} {locale === "en" ? "deals" : s.dealWord}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CategoryLinks({ onPick }: { onPick: () => void }) {
  const { locale } = useLang();
  const pages = [...CATEGORY_PAGES].sort((a, b) =>
    categoryLabel(a.category, locale).localeCompare(
      categoryLabel(b.category, locale),
      locale,
    ),
  );
  return (
    <ul className="grid grid-cols-2 gap-0.5 sm:grid-cols-4">
      {pages.map((c) => (
        <li key={c.urlSlug}>
          <Link
            href={categoryPath(c)}
            prefetch={false}
            onClick={onPick}
            className={linkClass}
          >
            {categoryLabel(c.category, locale)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
      fill="currentColor"
    >
      <path d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" />
    </svg>
  );
}

export function SiteMenu() {
  const { locale, t } = useLang();
  const text = TEXT[locale];
  const pathname = usePathname();
  const [panel, setPanel] = useState<Panel>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Pending close of a hover-opened dropdown, and which panel the mouse opened
  // (so the click that usually follows a hover doesn't shut it again).
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverOpened = useRef<Panel>(null);
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const close = () => {
    cancelClose();
    hoverOpened.current = null;
    setPanel(null);
    setMobileOpen(false);
  };

  // Close on navigation, on Escape (focus back on the button that opened it)
  // and on a click outside the menu.
  useEffect(close, [pathname]);
  useEffect(() => cancelClose, []);
  useEffect(() => {
    if (!panel && !mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const trigger = panel
        ? document.querySelector<HTMLElement>(`[aria-controls="site-menu-${panel}"]`)
        : null;
      close();
      trigger?.focus();
    };
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node))
        close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [panel, mobileOpen]);

  // Desktop with a mouse: a dropdown opens while the pointer is over its
  // button or its panel and closes HOVER_CLOSE_MS (150 ms) after it leaves both, so
  // moving from one to the other never shuts it. The button's hover area runs
  // down to the header's bottom edge, where the panel starts: no gap.
  const hoverProps = (p: Exclude<Panel, null>) => ({
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !canHover()) return;
      cancelClose();
      if (panel !== p) hoverOpened.current = p;
      setPanel(p);
    },
    onPointerLeave: (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !canHover()) return;
      cancelClose();
      closeTimer.current = setTimeout(() => {
        hoverOpened.current = null;
        setPanel((cur) => (cur === p ? null : cur));
      }, HOVER_CLOSE_MS);
    },
  });

  const trigger = (p: Exclude<Panel, null>, label: string) => (
    <button
      type="button"
      aria-expanded={panel === p}
      aria-controls={`site-menu-${p}`}
      {...hoverProps(p)}
      onClick={(e) => {
        // The click that follows a hover keeps the dropdown open (the hover
        // already opened it); keyboard (Enter/Space, detail 0), touch and a
        // second click toggle as usual.
        if (e.detail !== 0 && hoverOpened.current === p) {
          hoverOpened.current = null;
          return;
        }
        hoverOpened.current = null;
        setPanel(panel === p ? null : p);
      }}
      // The ::after strip below the button carries its hover area down to
      // the header's bottom edge (60px header, 40px button), where the
      // dropdown begins.
      className={`relative inline-flex min-h-10 items-center gap-1 rounded-lg px-2.5 text-sm font-medium transition-colors after:absolute after:inset-x-0 after:top-full after:h-2.5 hover:bg-white/10 hover:text-white ${
        panel === p ? "bg-white/10 text-white" : "text-white/85"
      }`}
    >
      {label}
      <Chevron open={panel === p} />
    </button>
  );

  const dropdown =
    "absolute inset-x-0 top-full z-50 border-b bg-card text-foreground shadow-lg";

  return (
    <div
      ref={rootRef}
      className="flex items-center"
      // Tabbing out of an open dropdown closes it.
      onBlur={(e: FocusEvent) => {
        if (panel && !rootRef.current?.contains(e.relatedTarget as Node | null)) {
          cancelClose();
          hoverOpened.current = null;
          setPanel(null);
        }
      }}
    >
      {/* Desktop, from lg: four items next to the logo and the controls on the
          right. Below 1024px they didn't fit (at 768px "Alle aanbiedingen" ran
          under the theme button), so there the menu button takes over. */}
      <nav aria-label={text.nav} className="hidden items-center gap-1 lg:flex">
        {trigger("stores", text.stores)}
        {trigger("categories", text.categories)}
        <Link
          href="/aanbiedingen"
          prefetch={false}
          className="inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-2.5 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
        >
          {text.all}
        </Link>
        <Link
          href={GUIDES.path}
          prefetch={false}
          className="inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-2.5 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
        >
          {locale === "en" ? GUIDES.nameEn : GUIDES.name}
        </Link>
        <div
          id="site-menu-stores"
          hidden={panel !== "stores"}
          className={dropdown}
          {...hoverProps("stores")}
        >
          <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
            <StoreLinks onPick={close} />
          </div>
        </div>
        <div
          id="site-menu-categories"
          hidden={panel !== "categories"}
          className={dropdown}
          {...hoverProps("categories")}
        >
          <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
            <CategoryLinks onPick={close} />
          </div>
        </div>
      </nav>

      {/* Mobile */}
      <button
        type="button"
        aria-expanded={mobileOpen}
        aria-controls="site-menu-mobile"
        aria-label={mobileOpen ? text.close : text.menu}
        onClick={() => setMobileOpen(!mobileOpen)}
        className="inline-flex size-9 items-center justify-center rounded-lg border border-white/25 sm:size-10 text-white transition-colors hover:bg-white/10 lg:hidden"
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        >
          {mobileOpen ? (
            <path d="M6 6l12 12M18 6L6 18" />
          ) : (
            <path d="M4 7h16M4 12h16M4 17h16" />
          )}
        </svg>
      </button>
      <nav
        id="site-menu-mobile"
        aria-label={text.nav}
        hidden={!mobileOpen}
        className={`${dropdown} max-h-[calc(100dvh-4rem)] overflow-y-auto lg:hidden`}
      >
        <div className="space-y-4 px-4 py-4">
          <section>
            <p className="mb-1 px-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {text.stores}
            </p>
            <StoreLinks onPick={close} />
          </section>
          <section>
            <p className="mb-1 px-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {text.categories}
            </p>
            <CategoryLinks onPick={close} />
          </section>
          <Link
            href="/aanbiedingen"
            prefetch={false}
            onClick={close}
            className={`${linkClass} font-medium`}
          >
            {text.allStores}
          </Link>
          <Link
            href={GUIDES.path}
            prefetch={false}
            onClick={close}
            className={`${linkClass} font-medium`}
          >
            {locale === "en" ? GUIDES.nameEn : GUIDES.name}
          </Link>
          {/* Below 768 px the header has no room for the favorites and basket
              links before signing in (header-nav.tsx), so they are here. Plain
              links: both are client pages that load their own data. */}
          <a href="/favorites" onClick={close} className={`${linkClass} font-medium md:hidden`}>
            {t("nav.favorites")}
          </a>
          <a href="/basket" onClick={close} className={`${linkClass} font-medium md:hidden`}>
            {t("nav.basket")}
          </a>
        </div>
      </nav>
    </div>
  );
}
