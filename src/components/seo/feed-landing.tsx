// src/components/seo/feed-landing.tsx
// The page behind /<winkel>, /<categorie> and /<winkel>/<categorie>: the same
// interactive feed as the home page, opened on that filter, with its first page
// rendered on the server (so the offers are in the HTML), then related links,
// the FAQ and structured data. Picking a filter in the feed moves the URL
// between these pages without a reload (offers-feed.tsx).
import Link from "next/link";
import { OffersFeed } from "@/components/offers/offers-feed";
import { JsonLd } from "./json-ld";
import { LandingExtras } from "./landing-extras";
import { getBrowseCounts, getHeroInitial, getLandingData } from "@/lib/queries/landing";
import { breadcrumbLd, faqLd, offerListLd } from "@/lib/structured-data";
import { landingFigures, landingIntro, landingSource } from "@/lib/landing-intro";
import {
  landingCrumbs,
  landingDescription,
  landingFaq,
  landingLinks,
  landingTitle,
  scopePath,
  type LandingScope,
} from "@/lib/landing-copy";

export async function FeedLanding({ scope }: { scope: LandingScope }) {
  const { store, category } = scope;
  const scopeQuery = { supermarket: store?.dbSlug, category: category?.category };
  const [data, counts, hero] = await Promise.all([
    getLandingData(scopeQuery),
    getBrowseCounts(),
    getHeroInitial(scopeQuery),
  ]);
  const crumbs = landingCrumbs(scope);
  const faq = landingFaq(scope, data);
  const intro = landingIntro(scope, data);
  const figures = intro ? landingFigures(scope, data, counts, intro.week) : undefined;

  return (
    <main>
      <JsonLd data={breadcrumbLd(crumbs)} />
      <JsonLd
        data={offerListLd({
          name: landingTitle(scope),
          description: landingDescription(scope, data),
          path: scopePath(scope),
          offers: data.offers,
          dateModified: data.updatedAt,
        })}
      />
      {faq.nl.length > 0 && <JsonLd data={faqLd(faq.nl)} />}

      <nav aria-label="Kruimelpad" className="mx-auto max-w-6xl px-3 pt-4 text-sm text-muted-foreground sm:px-6">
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
      </nav>

      <OffersFeed
        initialSupermarkets={store ? [store.dbSlug] : []}
        initialCategories={category ? [category.category] : []}
        initialPage={data.firstPage}
        updatedAt={data.updatedAt}
        intro={intro}
        source={landingSource(scope)}
        heroInitial={hero}
      />

      <LandingExtras
        storeSlug={store?.dbSlug}
        category={category?.category}
        sections={landingLinks(scope, counts)}
        faq={faq}
        figures={figures}
      />
    </main>
  );
}
