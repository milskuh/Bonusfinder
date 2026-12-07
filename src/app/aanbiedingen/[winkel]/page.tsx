// /aanbiedingen/<winkel> — indexable landing page per supermarket ("albert heijn
// bonus deze week", "jumbo aanbiedingen"). Server-rendered and revalidated, so
// crawlers get the deals, headings, FAQ and structured data in the HTML.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPage } from "@/components/seo/landing-page";
import { getLandingData } from "@/lib/queries/landing";
import { breadcrumbLd, faqLd, offerListLd } from "@/lib/structured-data";
import { SITE_URL } from "@/lib/config";
import {
  CATEGORY_PAGES,
  STORE_PAGES,
  dayLabel,
  euroLabel,
  feedPath,
  storeByUrlSlug,
  storePath,
  type StorePage,
} from "@/lib/seo";

// Offers change on each scrape (three times a day); re-render at most every 30 min.
export const revalidate = 1800;

// Render each page on its first visit, then serve it from the ISR cache (no
// build-time database access). Unknown slugs still 404 via notFound().
export function generateStaticParams() {
  return [];
}

type Params = Promise<{ winkel: string }>;

const titleFor = (s: StorePage) => `${s.name} ${s.dealWord} deze week`;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const store = storeByUrlSlug((await params).winkel);
  if (!store) return {};
  const data = await getLandingData({ supermarket: store.dbSlug });
  const until = data.usualUntil ? ` Geldig t/m ${dayLabel(data.usualUntil)}.` : "";
  const description =
    data.total > 0
      ? `Alle ${data.total} ${store.name} aanbiedingen van deze week op één rij, met prijzen, kortingen en 1+1 gratis acties.${until} Dagelijks bijgewerkt.`
      : `De ${store.name} aanbiedingen van deze week op Bonusfinder: prijzen, kortingen en acties, dagelijks bijgewerkt.`;
  const path = storePath(store);
  return {
    title: `${titleFor(store)} – alle aanbiedingen`,
    description,
    alternates: { canonical: path },
    // A store without current offers (e.g. a scrape outage) is a thin page.
    robots: data.total > 0 ? undefined : { index: false, follow: true },
    openGraph: { title: titleFor(store), description, url: path, type: "website", locale: "nl_NL" },
  };
}

export default async function StoreLandingPage({ params }: { params: Params }) {
  const store = storeByUrlSlug((await params).winkel);
  if (!store) notFound();

  const data = await getLandingData({ supermarket: store.dbSlug });
  const path = storePath(store);
  const h1 = titleFor(store);
  const period =
    data.usualFrom && data.usualUntil
      ? ` De meeste aanbiedingen lopen van ${dayLabel(data.usualFrom)} tot en met ${dayLabel(data.usualUntil)}.`
      : "";
  const intro =
    data.total > 0
      ? `${data.total} aanbiedingen bij ${store.name}: prijzen, kortingen en acties uit de folder van deze week.${period}`
      : `Er staan op dit moment geen aanbiedingen van ${store.name} in Bonusfinder. Kijk bij de andere supermarkten hieronder.`;

  const faq: Array<{ q: string; a: string }> = [];
  if (data.total > 0) {
    faq.push({
      q: `Hoeveel aanbiedingen heeft ${store.name} deze week?`,
      a: `${store.name} heeft deze week ${data.total} aanbiedingen.${period} Bonusfinder haalt ze drie keer per dag op uit de folder en de website van ${store.name}.`,
    });
  }
  if (data.biggestDiscount) {
    faq.push({
      q: `Wat is de grootste korting bij ${store.name} deze week?`,
      a: `De grootste korting is ${data.biggestDiscount.percent}% op ${data.biggestDiscount.name}.`,
    });
  }
  if (data.cheapest) {
    faq.push({
      q: `Wat is de goedkoopste aanbieding bij ${store.name}?`,
      a: `${data.cheapest.name} voor ${euroLabel(data.cheapest.price)}.`,
    });
  }
  faq.push({
    q: `Staan de ${store.name} aanbiedingen van volgende week al online?`,
    a:
      data.upcomingTotal > 0
        ? `Ja. Er staan al ${data.upcomingTotal} aanbiedingen voor volgende week klaar; je vindt ze op Bonusfinder onder "Volgende week".`
        : `Nog niet. Zodra ${store.name} de folder van volgende week publiceert, staat die op Bonusfinder onder "Volgende week".`,
  });

  const crumbs = [
    { name: "Bonusfinder", path: "/" },
    { name: "Aanbiedingen", path: "/aanbiedingen" },
    { name: store.name, path },
  ];
  const offerUrl = (o: { product: { name: string }; supermarket: { slug: string } }) =>
    `${SITE_URL}${feedPath({ q: o.product.name, supermarket: o.supermarket.slug })}`;

  return (
    <LandingPage
      crumbs={crumbs}
      h1={h1}
      intro={intro}
      offersHeading={`Grootste kortingen bij ${store.name}`}
      offers={data.offers}
      total={data.total}
      feedHref={feedPath({ supermarket: store.dbSlug })}
      feedLabel={`Alle ${data.total} ${store.name} aanbiedingen bekijken en filteren`}
      emptyText={`Geen actuele aanbiedingen van ${store.name}.`}
      linkSections={[
        {
          heading: `${store.name} aanbiedingen per categorie`,
          links: data.byCategory.flatMap((c) => {
            const page = CATEGORY_PAGES.find((p) => p.category === c.category);
            return page
              ? [{ href: feedPath({ supermarket: store.dbSlug, category: c.category }), label: page.label, count: c.count }]
              : [];
          }),
        },
        {
          heading: "Aanbiedingen van andere supermarkten",
          links: STORE_PAGES.filter((s) => s.urlSlug !== store.urlSlug).map((s) => ({
            href: storePath(s),
            label: `${s.name} ${s.dealWord}`,
          })),
        },
      ]}
      faqHeading={`Veelgestelde vragen over de ${store.name} ${store.dealWord}`}
      faq={faq}
      jsonLd={[
        breadcrumbLd(crumbs),
        offerListLd({ name: h1, description: intro, path, offers: data.offers, offerUrl }),
        faqLd(faq),
      ]}
    />
  );
}
