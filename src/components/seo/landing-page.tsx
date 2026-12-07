// src/components/seo/landing-page.tsx
// Shared server-rendered layout for the store and category landing pages. Unlike
// the home feed (client-fetched), everything here is in the initial HTML, so
// search engines and AI crawlers that don't run JavaScript see the deals, the
// headings and the FAQ.
//
// Outline: h1 (page) → h2 per section → h3 per offer card (OfferCard) and per
// FAQ question. Reuses the feed's panel styles and OfferCard so the pages look
// like the rest of the site.
import Link from "next/link";
import type { ReactNode } from "react";
import { OfferCard } from "@/components/offers/offer-card";
import styles from "@/components/offers/offers-feed.module.css";
import { JsonLd } from "./json-ld";
import type { OfferListItem } from "@/hooks/use-offers";
import type { Crumb } from "@/lib/structured-data";

export interface LinkItem {
  href: string;
  label: string;
  count?: number;
}

export interface LandingPageProps {
  crumbs: Crumb[];
  h1: string;
  intro: ReactNode;
  offersHeading: string;
  offers: OfferListItem[];
  total: number;
  /** The interactive, filterable feed for this scope. */
  feedHref: string;
  feedLabel: string;
  emptyText: string;
  linkSections: Array<{ heading: string; links: LinkItem[] }>;
  faqHeading: string;
  faq: Array<{ q: string; a: string }>;
  jsonLd: Array<Record<string, unknown>>;
}

export function LandingPage(p: LandingPageProps) {
  return (
    <main className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-8">
      {p.jsonLd.map((d, i) => (
        <JsonLd key={i} data={d} />
      ))}

      <nav aria-label="Kruimelpad" className="mb-3 text-sm text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-1.5">
          {p.crumbs.map((c, i) => (
            <li key={c.path} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden>/</span>}
              {i < p.crumbs.length - 1 ? (
                <Link prefetch={false} href={c.path} className="hover:text-foreground hover:underline">
                  {c.name}
                </Link>
              ) : (
                <span aria-current="page" className="text-foreground">
                  {c.name}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <header className={`${styles.panel} ${styles.header} mb-4 sm:mb-6`}>
        <div className={styles.headerText}>
          <h1 className={styles.headerTitle}>{p.h1}</h1>
          <p className={styles.headerSubtitle}>{p.intro}</p>
        </div>
      </header>

      <section aria-labelledby="landing-offers" className={`${styles.panel} mb-4 sm:mb-6`}>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="landing-offers" className="text-base font-bold tracking-tight sm:text-lg">
            {p.offersHeading}
          </h2>
          {p.total > 0 && (
            <Link prefetch={false} href={p.feedHref} className="text-sm font-medium text-brand hover:underline">
              {p.feedLabel}
            </Link>
          )}
        </div>
        {p.offers.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">{p.emptyText}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:gap-4 xl:grid-cols-4">
            {p.offers.map((offer) => (
              <OfferCard key={offer.id} offer={offer} />
            ))}
          </div>
        )}
        {p.total > p.offers.length && (
          <p className="mt-4 text-center">
            <Link prefetch={false}
              href={p.feedHref}
              className="inline-block rounded-md border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent"
            >
              {p.feedLabel}
            </Link>
          </p>
        )}
      </section>

      {p.linkSections
        .filter((s) => s.links.length > 0)
        .map((s, i) => (
          <section key={s.heading} aria-labelledby={`landing-links-${i}`} className={`${styles.panel} mb-4 sm:mb-6`}>
            <h2 id={`landing-links-${i}`} className="mb-3 text-base font-bold tracking-tight sm:text-lg">
              {s.heading}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {s.links.map((l) => (
                <li key={l.href}>
                  <Link prefetch={false}
                    href={l.href}
                    className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-accent"
                  >
                    {l.label}
                    {l.count != null && <span className="tabular-nums text-muted-foreground">{l.count}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}

      {p.faq.length > 0 && (
        <section aria-labelledby="landing-faq" className={styles.panel}>
          <h2 id="landing-faq" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
            {p.faqHeading}
          </h2>
          <div className="space-y-4">
            {p.faq.map((f) => (
              <div key={f.q}>
                <h3 className="font-semibold">{f.q}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.a}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
