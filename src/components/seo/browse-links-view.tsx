"use client";

// Client half of BrowseLinks: renders the store and category links in the
// active language. Links don't prefetch: there are ~30 of them in view at once,
// and prefetching every page in one burst overloads the database.
import Link from "next/link";
import type { Category } from "@prisma/client";
import styles from "@/components/offers/offers-feed.module.css";
import { useLang } from "@/components/language-provider";
import { categoryLabel } from "@/lib/categories";
import { SCRAPE_FREQUENCY, SITE_URL } from "@/lib/config";

const MCP_URL = `${SITE_URL}/mcp`;

const chip =
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-accent";

const TEXT = {
  nl: {
    stores: "Aanbiedingen per supermarkt",
    categories: "Aanbiedingen per categorie",
    about: "Over check de bonus",
    aboutText:
      `Check de bonus verzamelt ${SCRAPE_FREQUENCY.nl} alle supermarkt aanbiedingen van Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS, Hoogvliet, DekaMarkt en Gall & Gall: de AH bonus, folderacties, 1+1 gratis en andere kortingen. Zo zie je in één overzicht waar je boodschappen deze week het goedkoopst zijn, zonder elke folder door te bladeren.`,
    mcpTitle: "Nieuw: supermarkt aanbiedingen opvragen in Claude",
    mcpIntro:
      "Met de check de bonus MCP-server stel je je vraag aan je AI-assistent, bijvoorbeeld: “Waar is koffie deze week het goedkoopst?” De assistent zoekt dan live in dezelfde aanbiedingen als deze site en linkt terug naar check de bonus.",
    mcpPoints: [
      "Zoek aanbiedingen op product, supermarkt, categorie of actie, zoals 1+1 gratis of 2e halve prijs.",
      "Vergelijk één product bij alle supermarkten op prijs per kilo, liter of stuk.",
      "Geef je boodschappenlijst op en zie bij welke supermarkt, of welke combinatie, je het goedkoopst uit bent.",
    ],
    mcpSetupBefore: "Gratis en zonder account: voeg ",
    mcpSetupAfter: " toe als connector in Claude of in een andere AI-assistent die MCP ondersteunt.",
  },
  en: {
    stores: "Deals by supermarket",
    categories: "Deals by category",
    about: "About check de bonus",
    aboutText:
      `Check de bonus collects all supermarket deals from Albert Heijn, Jumbo, Lidl, Aldi, Dirk, PLUS, Hoogvliet, DekaMarkt and Gall & Gall ${SCRAPE_FREQUENCY.en}: the AH bonus, flyer deals, buy-one-get-one-free and other discounts. One overview shows where your groceries are cheapest this week, without leafing through every flyer.`,
    mcpTitle: "New: ask Claude about supermarket deals",
    mcpIntro:
      "With the check de bonus MCP server you can ask your AI assistant things like “Where is coffee cheapest this week?” The assistant searches the same live deals as this site and links back to check de bonus.",
    mcpPoints: [
      "Search deals by product, supermarket, category or promotion, such as buy one get one free.",
      "Compare one product across all supermarkets by price per kilo, litre or item.",
      "Give it your shopping list and see which supermarket, or which mix of stores, is cheapest.",
    ],
    mcpSetupBefore: "Free and no account needed: add ",
    mcpSetupAfter: " as a connector in Claude or in any other AI assistant that supports MCP.",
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
                {s.count > 0 && <span className="tabular-nums text-muted-foreground">{s.count}</span>}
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
                {c.count > 0 && <span className="tabular-nums text-muted-foreground">{c.count}</span>}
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

          <h3 className="mt-4 mb-1 text-sm font-semibold tracking-tight text-foreground">{text.mcpTitle}</h3>
          <p className="text-sm text-muted-foreground">{text.mcpIntro}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {text.mcpPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted-foreground">
            {text.mcpSetupBefore}
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs break-all text-foreground">{MCP_URL}</code>
            {text.mcpSetupAfter}
          </p>
        </section>
      )}
    </div>
  );
}
