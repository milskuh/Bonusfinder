"use client";

// Links to every page of a store/category page (/albert-heijn?pagina=2):
// plain <a href> links, so crawlers reach all offers without running the
// infinite scroll. Shows the first and last page, and two pages either side of
// the current one.
import { useLang } from "@/components/language-provider";
import styles from "@/components/offers/offers-feed.module.css";

/** Page numbers to show, with null for a gap: 1 … 4 5 [6] 7 8 … 13. */
function pageList(current: number, count: number): Array<number | null> {
  const out: Array<number | null> = [];
  for (let p = 1; p <= count; p++) {
    if (p === 1 || p === count || Math.abs(p - current) <= 2) out.push(p);
    else if (out[out.length - 1] !== null) out.push(null);
  }
  return out;
}

export function PaginationNav({
  current,
  count,
  hrefs,
}: {
  current: number;
  count: number;
  /** The URL of each page, index 0 = page 1. */
  hrefs: string[];
}) {
  const { t } = useLang();
  if (count < 2) return null;
  const link = "inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-3 text-sm font-medium";
  return (
    <nav aria-label={t("pagination.label")} className="mx-auto max-w-page px-3 pb-6 sm:px-6 lg:px-10">
      <div className={`${styles.panel} flex flex-wrap items-center justify-center gap-1`}>
        {current > 1 && (
          <a href={hrefs[current - 2]} rel="prev" className={`${link} hover:bg-muted`}>
            {t("pagination.prev")}
          </a>
        )}
        {pageList(current, count).map((p, i) =>
          p === null ? (
            <span key={`gap${i}`} aria-hidden className="px-1 text-muted-foreground">
              …
            </span>
          ) : p === current ? (
            <span key={p} aria-current="page" className={`${link} bg-primary text-primary-foreground`}>
              {p}
            </span>
          ) : (
            <a key={p} href={hrefs[p - 1]} className={`${link} hover:bg-muted`} aria-label={t("pagination.page", { n: p })}>
              {p}
            </a>
          ),
        )}
        {current < count && (
          <a href={hrefs[current]} rel="next" className={`${link} hover:bg-muted`}>
            {t("pagination.next")}
          </a>
        )}
      </div>
    </nav>
  );
}
