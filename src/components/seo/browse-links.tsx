// src/components/seo/browse-links.tsx
// Server-rendered links to every store and category landing page, with live
// counts. Used on the home page (below the feed) and on /aanbiedingen. Gives
// crawlers a plain-HTML path to every landing page, and the home page real text
// even though its feed loads client-side. Headings start at h2 (the page owns h1).
import Link from "next/link";
import styles from "@/components/offers/offers-feed.module.css";
import { getBrowseCounts } from "@/lib/queries/landing";
import { CATEGORY_PAGES, STORE_PAGES, categoryPath, storePath } from "@/lib/seo";

const chip =
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-accent";

export async function BrowseLinks({ withAbout = false }: { withAbout?: boolean }) {
  const { byStore, byCategory } = await getBrowseCounts();
  const stores = STORE_PAGES.filter((s) => (byStore.get(s.dbSlug) ?? 0) > 0);
  const categories = CATEGORY_PAGES.filter((c) => (byCategory.get(c.category) ?? 0) > 0);

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-3 pb-8 sm:space-y-6 sm:px-6">
      <section aria-labelledby="browse-stores" className={styles.panel}>
        <h2 id="browse-stores" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
          Aanbiedingen per supermarkt
        </h2>
        <ul className="flex flex-wrap gap-2">
          {stores.map((s) => (
            <li key={s.urlSlug}>
              <Link href={storePath(s)} className={chip}>
                {s.name} {s.dealWord}
                <span className="tabular-nums text-muted-foreground">{byStore.get(s.dbSlug)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="browse-categories" className={styles.panel}>
        <h2 id="browse-categories" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
          Aanbiedingen per categorie
        </h2>
        <ul className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <li key={c.urlSlug}>
              <Link href={categoryPath(c)} className={chip}>
                {c.label}
                <span className="tabular-nums text-muted-foreground">{byCategory.get(c.category)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {withAbout && (
        <section aria-labelledby="browse-about" className={styles.panel}>
          <h2 id="browse-about" className="mb-2 text-base font-bold tracking-tight sm:text-lg">
            Over Bonusfinder
          </h2>
          <p className="text-sm text-muted-foreground">
            Bonusfinder verzamelt elke dag de aanbiedingen van Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS,
            Hoogvliet, DekaMarkt en Gall &amp; Gall: de bonus, folderacties, 1+1 gratis en andere kortingen. Zo zie je
            in één overzicht waar je boodschappen deze week het goedkoopst zijn, zonder elke folder door te bladeren.
            Je kunt de aanbiedingen ook opvragen in Claude en andere AI-assistenten via onze MCP-server.
          </p>
        </section>
      )}
    </div>
  );
}
