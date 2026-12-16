// /aanbiedingen — hub page linking every store and category landing page. Also
// the middle crumb of their breadcrumbs.
import type { Metadata } from "next";
import { BrowseLinks } from "@/components/seo/browse-links";
import { JsonLd } from "@/components/seo/json-ld";
import styles from "@/components/offers/offers-feed.module.css";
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
    <main className="py-4 sm:py-8">
      <JsonLd
        data={breadcrumbLd([
          { name: "Check de bonus", path: "/" },
          { name: "Aanbiedingen", path: "/aanbiedingen" },
        ])}
      />
      <div className="mx-auto mb-4 max-w-6xl px-3 sm:mb-6 sm:px-6">
        <header className={`${styles.panel} ${styles.header}`}>
          <div className={styles.headerText}>
            <h1 className={styles.headerTitle}>Supermarktaanbiedingen per winkel en categorie</h1>
            <p className={styles.headerSubtitle}>
              Kies een supermarkt of een productcategorie om alle aanbiedingen van deze week te zien.
            </p>
          </div>
        </header>
      </div>
      <BrowseLinks withAbout />
    </main>
  );
}
