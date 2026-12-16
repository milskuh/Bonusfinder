// /aanbiedingen — hub page linking every store and category landing page. Also
// the middle crumb of their breadcrumbs.
import type { Metadata } from "next";
import { BrowseLinks } from "@/components/seo/browse-links";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbLd } from "@/lib/structured-data";
import { metaTitle, openGraphFor } from "@/lib/seo";

export const revalidate = 1800;

const title = metaTitle(
  "Alle supermarkt aanbiedingen per winkel en categorie",
  "Alle aanbiedingen per winkel en categorie",
);
const description =
  "Alle supermarkt aanbiedingen van deze week, per winkel (AH bonus, Jumbo, Lidl, Aldi, Dirk, PLUS en meer) of per categorie, zoals vlees, koffie en bier.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/aanbiedingen" },
  openGraph: openGraphFor({ title, description, path: "/aanbiedingen" }),
};

export default function AanbiedingenHub() {
  return (
    <main className="pb-4 sm:pb-8">
      <JsonLd
        data={breadcrumbLd([
          { name: "CheckDeBonus", path: "/" },
          { name: "Aanbiedingen", path: "/aanbiedingen" },
        ])}
      />
      {/* The mint title band, as on the feed pages (offers-feed.tsx). */}
      <div className="mb-4 border-b border-band-line bg-band text-band-foreground sm:mb-6">
        <header className="mx-auto max-w-page px-4 pt-5 pb-6 sm:px-6 lg:px-10 sm:pt-6 sm:pb-8">
          <h1 className="font-display text-[clamp(1.9rem,6vw,3.75rem)] leading-[1.02] font-[750] tracking-[-0.04em] text-balance [font-variation-settings:'opsz'_48]">
            Supermarktaanbiedingen per winkel en categorie
          </h1>
          <p className="mt-2.5 text-base text-band-muted sm:mt-3.5 sm:text-[21px]">
            Kies een supermarkt of een productcategorie om alle aanbiedingen van deze week te zien.
          </p>
        </header>
      </div>
      <BrowseLinks withAbout />
    </main>
  );
}
