import { OffersFeed } from "@/components/offers/offers-feed";
import { BrowseLinks } from "@/components/seo/browse-links";
import { JsonLd } from "@/components/seo/json-ld";
import { getHomeFirstPage } from "@/lib/queries/landing";
import { siteLd } from "@/lib/structured-data";

// The feed's first page (newest first, this week) is fetched on the server, so
// the home page HTML has offers in it; the rest loads client-side while you
// scroll. BrowseLinks adds plain-HTML links to every store and category page
// (plus a short description), where every offer is in the HTML.
export const revalidate = 1800;

export default async function Home() {
  const firstPage = await getHomeFirstPage();
  return (
    <main>
      <JsonLd data={siteLd()} />
      <OffersFeed initialPage={firstPage} />
      <BrowseLinks withAbout />
    </main>
  );
}
