"use client";

// Client half of BrowseLinks: renders the store and category links in the
// active language. Links don't prefetch: there are ~30 of them in view at once,
// and prefetching every page in one burst overloads the database.
import Link from "next/link";
import type { Category } from "@prisma/client";
import styles from "@/components/offers/offers-feed.module.css";
import { useLang } from "@/components/language-provider";
import { categoryLabel } from "@/lib/categories";

const chip =
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-accent";

const TEXT = {
  nl: {
    stores: "Aanbiedingen per supermarkt",
    categories: "Aanbiedingen per categorie",
    about: "Over Bonusfinder",
    aboutText:
      "Bonusfinder verzamelt elke dag de aanbiedingen van Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS, Hoogvliet, DekaMarkt en Gall & Gall: de bonus, folderacties, 1+1 gratis en andere kortingen. Zo zie je in één overzicht waar je boodschappen deze week het goedkoopst zijn, zonder elke folder door te bladeren. Je kunt de aanbiedingen ook opvragen in Claude en andere AI-assistenten via onze MCP-server.",
  },
  en: {
    stores: "Deals by supermarket",
    categories: "Deals by category",
    about: "About Bonusfinder",
    aboutText:
      "Bonusfinder collects the deals of Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS, Hoogvliet, DekaMarkt and Gall & Gall every day: the bonus, flyer deals, buy-one-get-one-free and other discounts. One overview shows where your groceries are cheapest this week, without leafing through every flyer. You can also ask for the deals in Claude and other AI assistants through our MCP server.",
  },
} as const;

export interface BrowseStore {
  href: string;
  name: string;
  dealWord: string;
  count: number;
}

export interface BrowseCategory {
  href: string;
  category: Category;
  count: number;
}

export function BrowseLinksView({
  stores,
  categories,
  withAbout,
}: {
  stores: BrowseStore[];
  categories: BrowseCategory[];
  withAbout: boolean;
}) {
  const { locale } = useLang();
  const text = TEXT[locale];

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-3 pb-8 sm:space-y-6 sm:px-6">
      <section aria-labelledby="browse-stores" className={styles.panel}>
        <h2 id="browse-stores" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
          {text.stores}
        </h2>
        <ul className="flex flex-wrap gap-2">
          {stores.map((s) => (
            <li key={s.href}>
              <Link href={s.href} prefetch={false} className={chip}>
                {s.name} {locale === "en" ? "deals" : s.dealWord}
                <span className="tabular-nums text-muted-foreground">{s.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="browse-categories" className={styles.panel}>
        <h2 id="browse-categories" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
          {text.categories}
        </h2>
        <ul className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <li key={c.href}>
              <Link href={c.href} prefetch={false} className={chip}>
                {categoryLabel(c.category, locale)}
                <span className="tabular-nums text-muted-foreground">{c.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {withAbout && (
        <section aria-labelledby="browse-about" className={styles.panel}>
          <h2 id="browse-about" className="mb-2 text-base font-bold tracking-tight sm:text-lg">
            {text.about}
          </h2>
          <p className="text-sm text-muted-foreground">{text.aboutText}</p>
        </section>
      )}
    </div>
  );
}
