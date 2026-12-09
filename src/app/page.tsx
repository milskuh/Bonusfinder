import type { Metadata } from "next";
import { OffersFeed } from "@/components/offers/offers-feed";
import { BrowseLinks } from "@/components/seo/browse-links";
import { JsonLd } from "@/components/seo/json-ld";
import { siteLd } from "@/lib/structured-data";
import { getHeroInitial, getHomeFirstPage, orBuildFallback } from "@/lib/queries/landing";
import { openGraphFor } from "@/lib/seo";
import { APP_DESCRIPTION, APP_TITLE_DEFAULT } from "@/lib/config";

// The top deals and the feed's first page are rendered on the server (then the
// feed takes over in the browser); BrowseLinks puts plain-HTML links to every
// store and category page (plus a short description) in the server response, so
// crawlers that don't run JavaScript still find the site's content.
export const revalidate = 1800;

export const metadata: Metadata = {
  openGraph: openGraphFor({ title: APP_TITLE_DEFAULT, description: APP_DESCRIPTION, path: "/" }),
};

export default async function Home() {
  // The top deals and the first feed page are rendered on the server, so the
  // offers (names, prices) are in the HTML; the feed takes over in the browser.
  const [firstPage, hero] = await Promise.all([
    orBuildFallback(getHomeFirstPage(), undefined),
    orBuildFallback(getHeroInitial({}), undefined),
  ]);
  return (
    <main>
      <JsonLd data={siteLd()} />
      <OffersFeed initialPage={firstPage} heroInitial={hero} />
      <BrowseLinks withAbout />
    </main>
  );
}
