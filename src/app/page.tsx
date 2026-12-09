import type { Metadata } from "next";
import { OffersFeed } from "@/components/offers/offers-feed";
import { BrowseLinks } from "@/components/seo/browse-links";
import { JsonLd } from "@/components/seo/json-ld";
import { siteLd } from "@/lib/structured-data";
import { openGraphFor } from "@/lib/seo";
import { APP_DESCRIPTION, APP_TITLE_DEFAULT } from "@/lib/config";

// The feed itself loads client-side; BrowseLinks puts plain-HTML links to every
// store and category page (plus a short description) in the server response, so
// crawlers that don't run JavaScript still find the site's content.
export const revalidate = 1800;

export const metadata: Metadata = {
  openGraph: openGraphFor({ title: APP_TITLE_DEFAULT, description: APP_DESCRIPTION, path: "/" }),
};

export default function Home() {
  return (
    <main>
      <JsonLd data={siteLd()} />
      <OffersFeed />
      <BrowseLinks withAbout />
    </main>
  );
}
