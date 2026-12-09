// src/components/seo/next-week-landing.tsx
// /<winkel>/volgende-week: the store's feed opened on next week, with its own
// H1 and answer block (next-week.ts), next week's first page rendered on the
// server and a link back to this week. Before the store publishes next week's
// folder the feed is empty and the answer says when it is expected; the page
// stays indexable so the URL is stable.
import Link from "next/link";
import { OffersFeed } from "@/components/offers/offers-feed";
import { JsonLd } from "./json-ld";
import { getNextWeekData } from "@/lib/queries/landing";
import { breadcrumbLd, offerListLd } from "@/lib/structured-data";
import { nextWeekCopy } from "@/lib/next-week";
import { storeNextWeekPath, storePath, type StorePage } from "@/lib/seo";
import { landingSource } from "@/lib/landing-intro";

export async function NextWeekLanding({ store }: { store: StorePage }) {
  const data = await getNextWeekData(store.dbSlug);
  const copy = nextWeekCopy(store, data);
  const crumbs = [
    { name: "Bonusfinder", path: "/" },
    { name: store.name, path: storePath(store) },
    { name: "Volgende week", path: storeNextWeekPath(store) },
  ];

  return (
    <main>
      <JsonLd data={breadcrumbLd(crumbs)} />
      <JsonLd
        data={offerListLd({
          name: copy.intro.nl.h1,
          description: copy.description,
          path: storeNextWeekPath(store),
          offers: data.firstPage.items,
          dateModified: data.updatedAt,
        })}
      />

      <nav
        aria-label="Kruimelpad"
        className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 pt-4 text-sm text-muted-foreground sm:px-6"
      >
        <ol className="flex flex-wrap items-center gap-1.5">
          {crumbs.map((c, i) => (
            <li key={c.path} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden>/</span>}
              {i < crumbs.length - 1 ? (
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
        <Link prefetch={false} href={storePath(store)} className="font-medium text-foreground hover:underline">
          {store.name} {store.dealWord} deze week
        </Link>
      </nav>

      <OffersFeed
        initialSupermarkets={[store.dbSlug]}
        initialTimeframe="upcoming"
        initialPage={data.firstPage}
        updatedAt={data.updatedAt}
        intro={copy.intro}
        source={landingSource({ store })}
      />
    </main>
  );
}
