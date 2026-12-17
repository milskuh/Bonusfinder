// src/components/seo/all-next-week-landing.tsx
// /volgende-week: every store's offers that have not started yet, in the feed
// opened on next week with no store chosen, rendered on the server. Under the
// H1 and answer block (allStoresNextWeekCopy): per supermarket whether its new
// folder is out, linking to its own /<winkel>/volgende-week, and the FAQ.
// Before any supermarket's folder is out, the biggest discounts of this week
// fill the page, as on the store pages. The feed's week toggle on the home page
// lands here too (filterPath), so "next week" has a URL that renders on the
// server instead of /?timeframe=upcoming.
import Link from "next/link";
import { OffersFeed } from "@/components/offers/offers-feed";
import { JsonLd } from "./json-ld";
import { NextWeekStores } from "./next-week-stores";
import { ThisWeekPreview } from "./this-week-preview";
import { getHeroInitial, getNextWeekOverview, getTopThisWeek } from "@/lib/queries/landing";
import { breadcrumbLd, faqLd, offerListLd } from "@/lib/structured-data";
import { allStoresNextWeekCopy } from "@/lib/next-week";
import { NEXT_WEEK_PATH, storeNextWeekPath } from "@/lib/seo";

export async function AllNextWeekLanding() {
  const [data, top, hero] = await Promise.all([getNextWeekOverview(), getTopThisWeek(), getHeroInitial({}, "upcoming")]);
  const copy = allStoresNextWeekCopy(data.stores);
  const crumbs = [
    { name: "Check de bonus", path: "/" },
    { name: "Volgende week", path: NEXT_WEEK_PATH },
  ];

  return (
    <main>
      <JsonLd data={breadcrumbLd(crumbs)} />
      <JsonLd
        data={offerListLd({
          name: copy.intro.nl.h1,
          description: copy.description,
          path: NEXT_WEEK_PATH,
          offers: data.firstPage.items,
          dateModified: data.updatedAt,
        })}
      />
      <JsonLd data={faqLd(copy.faq.nl)} />

      {/* In the mint title band, right above the page title (offers-feed.tsx). */}
      <div className="bg-band text-band-muted [overflow-anchor:none]">
      <nav
        aria-label="Kruimelpad"
        className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 pt-4 text-sm sm:px-6"
      >
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link prefetch={false} href="/" className="hover:text-foreground hover:underline">
              Check de bonus
            </Link>
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden>/</span>
            <span aria-current="page" className="text-foreground">
              Volgende week
            </span>
          </li>
        </ol>
        <Link prefetch={false} href="/" className="font-medium text-foreground hover:underline">
          Aanbiedingen deze week
        </Link>
      </nav>
      </div>

      <OffersFeed
        initialTimeframe="upcoming"
        initialPage={data.firstPage}
        heroInitial={hero}
        updatedAt={data.updatedAt}
        intro={copy.intro}
        source={null}
      />

      {!copy.online && <ThisWeekPreview offers={top.items} />}

      <NextWeekStores
        stores={copy.stores.map((s) => ({
          name: s.store.name,
          href: storeNextWeekPath(s.store),
          online: s.online,
          nl: s.nl,
          en: s.en,
        }))}
        faq={copy.faq}
      />
    </main>
  );
}
