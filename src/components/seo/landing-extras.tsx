"use client";

// Below the feed on /<winkel>, /<categorie> and /<winkel>/<categorie>: links to
// related pages and the FAQ, in the active language. The data and both FAQ
// versions come from the server (landing-copy.ts); only the labels are picked
// here. Links don't prefetch (a burst of page prefetches overloads the DB).
import Link from "next/link";
import type { Category } from "@prisma/client";
import styles from "@/components/offers/offers-feed.module.css";
import { useLang } from "@/components/language-provider";
import { categoryLabel } from "@/lib/categories";
import { CATEGORY_PAGES, nounTitle, storeByDbSlug } from "@/lib/seo";
import type { Faq, LinkSection, LinkSectionKind } from "@/lib/landing-copy";
import type { Locale } from "@/lib/i18n";

const chip =
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-accent";

/**
 * Section headings. `cat` is the category label in the active language; in
 * Dutch the noun reads better in a heading ("Vegetarische producten per
 * supermarkt", not "Vegetarisch per supermarkt").
 */
function sectionHeading(kind: LinkSectionKind, store: string, cat: string, locale: Locale): string {
  const en = locale === "en";
  switch (kind) {
    case "storeCategories":
      return en ? `${store} deals by category` : `${store} aanbiedingen per categorie`;
    case "otherStores":
      return en ? "Deals at other supermarkets" : "Aanbiedingen van andere supermarkten";
    case "categoryStores":
      return en ? `${cat} by supermarket` : `${cat} per supermarkt`;
    case "otherCategories":
      return en ? "Other categories" : "Andere categorieën";
    case "storeOtherCategories":
      return en ? `Other categories at ${store}` : `Andere categorieën bij ${store}`;
    case "categoryOtherStores":
      return en ? `${cat} at other supermarkets` : `${cat} bij andere supermarkten`;
  }
}

export function LandingExtras({
  storeSlug,
  category,
  sections,
  faq,
  figures,
}: {
  storeSlug?: string;
  category?: Category;
  sections: LinkSection[];
  faq: { nl: Faq; en: Faq };
  /** This week's numbers in two or three sentences (landing-intro.ts). */
  figures?: { nl: string[]; en: string[] };
}) {
  const { locale, t } = useLang();
  const storeName = storeSlug ? (storeByDbSlug(storeSlug)?.name ?? storeSlug) : "";
  const page = category ? CATEGORY_PAGES.find((p) => p.category === category) : undefined;
  // Headings: the English label, or the Dutch noun ("Vegetarische producten").
  const catName = !category ? "" : locale === "en" || !page ? categoryLabel(category, locale) : nounTitle(page);
  const items = faq[locale];
  const cat = locale === "en" || !page ? catName.toLowerCase() : page.noun;
  const faqTitle =
    locale === "en"
      ? storeName && cat
        ? `Questions about ${cat} deals at ${storeName}`
        : `Questions about ${storeName || cat} deals`
      : storeName && cat
        ? `Veelgestelde vragen over ${cat} bij ${storeName}`
        : storeName
          ? `Veelgestelde vragen over de ${storeName} aanbiedingen`
          : `Veelgestelde vragen over ${cat} in de aanbieding`;

  // "Albert Heijn in cijfers", "Groente in cijfers", "Groente bij Albert Heijn in cijfers".
  const figuresSubject = storeName && catName ? `${catName} ${locale === "en" ? "at" : "bij"} ${storeName}` : storeName || catName;
  const figureLines = figures?.[locale] ?? [];

  return (
    <div className="mx-auto max-w-page space-y-4 px-3 pb-8 sm:space-y-6 sm:px-6 lg:px-10">
      {figureLines.length > 0 && (
        <section aria-labelledby="landing-figures" className={styles.panel}>
          <h2 id="landing-figures" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
            {t("landing.figures", { subject: figuresSubject })}
          </h2>
          <p className="text-sm text-muted-foreground">{figureLines.join(" ")}</p>
        </section>
      )}

      {sections
        .filter((s) => s.links.length > 0)
        .map((s, i) => (
          <section key={s.kind} aria-labelledby={`landing-links-${i}`} className={styles.panel}>
            <h2 id={`landing-links-${i}`} className="mb-3 text-base font-bold tracking-tight sm:text-lg">
              {sectionHeading(s.kind, storeName, catName, locale)}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {s.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} prefetch={false} className={chip}>
                    {l.category
                      ? categoryLabel(l.category, locale)
                      : (storeByDbSlug(l.storeSlug ?? "")?.name ?? l.storeSlug)}
                    {l.count != null && (
                      <span className="tabular-nums text-muted-foreground">{l.count}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}

      {items.length > 0 && (
        <section aria-labelledby="landing-faq" className={styles.panel}>
          <h2 id="landing-faq" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
            {faqTitle}
          </h2>
          <div className="space-y-4">
            {items.map((f) => (
              <div key={f.q}>
                <h3 className="text-sm font-semibold">{f.q}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.a}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
