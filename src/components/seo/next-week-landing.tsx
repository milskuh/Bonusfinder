// src/components/seo/next-week-landing.tsx
// /<winkel>/volgende-week: the store's feed opened on next week, with its own
// H1 and answer block (next-week.ts), next week's first page rendered on the
// server and a link back to this week. Before the store publishes next week's
// folder (GSC indexing task I5) the page gives next week's dates, says when the
// folder is expected (only where the store says so), and shows the store's
// biggest discounts of this week as cards with a link to the store page. The
// FAQ answers whether next week's offers are online. The page stays indexable
// so the URL is stable.
import Link from "next/link";
import { OffersFeed } from "@/components/offers/offers-feed";
import { JsonLd } from "./json-ld";
import { LandingExtras } from "./landing-extras";
import { ThisWeekPreview } from "./this-week-preview";
import { getHeroInitial, getLandingData, getNextWeekData, getTopThisWeek } from "@/lib/queries/landing";
import { breadcrumbLd, faqLd, offerListLd } from "@/lib/structured-data";
import { nextWeekCopy } from "@/lib/next-week";
import { nextWeekFaq } from "@/lib/landing-copy";
import { storeNextWeekPath, storePath, type StorePage } from "@/lib/seo";
import { landingSource } from "@/lib/landing-intro";

export async function NextWeekLanding({ store }: { store: StorePage }) {
  const [data, thisWeek, top, hero] = await Promise.all([
    getNextWeekData(store.dbSlug),
    getLandingData({ supermarket: store.dbSlug }),
    getTopThisWeek(store.dbSlug),
    getHeroInitial({ supermarket: store.dbSlug }, "upcoming"),
  ]);
  const current = thisWeek.usualFrom && thisWeek.usualUntil ? { from: thisWeek.usualFrom, until: thisWeek.usualUntil } : null;
  const copy = nextWeekCopy(store, data, new Date(), current);
  const question = nextWeekFaq(store, copy.online ? data.total : 0, true);
  const faq = { nl: [question.nl], en: [question.en] };
  const crumbs = [
    { name: "Check de bonus", path: "/" },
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
      <JsonLd data={faqLd(faq.nl)} />

      {/* In the mint title band, right above the page title (offers-feed.tsx). */}
      <div className="bg-band text-band-muted [overflow-anchor:none]">
      <nav
        aria-label="Kruimelpad"
        className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 pt-4 text-sm sm:px-6"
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
      </div>

      <OffersFeed
        initialSupermarkets={[store.dbSlug]}
        initialTimeframe="upcoming"
        initialPage={data.firstPage}
        heroInitial={hero}
        updatedAt={data.updatedAt}
        intro={copy.intro}
        source={landingSource({ store })}
      />

      {!copy.online && <ThisWeekPreview storeSlug={store.dbSlug} offers={top.items} total={thisWeek.total} />}

      <LandingExtras storeSlug={store.dbSlug} sections={[]} faq={faq} />
    </main>
  );
}
