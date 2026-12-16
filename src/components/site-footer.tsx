"use client";

// Site-wide footer: links to every supermarket page and every category page (so
// each page links to all of them, for visitors and crawlers alike), the site's
// other pages, and the cookie settings. Client component so it can read the
// language context and re-open the cookie consent banner (lets a visitor change
// or withdraw an earlier analytics choice, the counterpart to the opt-in).
// Links don't prefetch: a burst of page prefetches overloads the database.
import Link from "next/link";
import { useLang } from "@/components/language-provider";
import { openCookieSettings } from "@/components/cookie-consent";
import { APP_NAME, OWNER } from "@/lib/config";
import { categoryLabel } from "@/lib/categories";
import { CATEGORY_PAGES, NEXT_WEEK_PATH, STORE_PAGES, categoryPath, storePath } from "@/lib/seo";
import { GUIDES } from "@/lib/guides/config";

const TEXT = {
  nl: {
    stores: "Aanbiedingen per supermarkt",
    categories: "Aanbiedingen per categorie",
    site: "CheckDeBonus",
    all: "Alle supermarkt aanbiedingen",
    overview: "Overzicht per winkel en categorie",
    nextWeek: "Aanbiedingen volgende week",
    ai: "CheckDeBonus in je AI-assistent (MCP)",
    report: "Fout gezien in een aanbieding? Meld het via",
  },
  en: {
    stores: "Deals by supermarket",
    categories: "Deals by category",
    site: "CheckDeBonus",
    all: "All supermarket deals",
    overview: "Overview by store and category",
    nextWeek: "Next week's deals",
    ai: "CheckDeBonus in your AI assistant (MCP)",
    report: "Spotted a mistake in a deal? Let us know at",
  },
} as const;

const heading = "mb-3 text-sm font-semibold text-foreground";
const link = "transition-colors hover:text-foreground hover:underline";

export function SiteFooter() {
  const { t, locale } = useLang();
  const text = TEXT[locale];
  const categories = [...CATEGORY_PAGES].sort((a, b) =>
    categoryLabel(a.category, locale).localeCompare(categoryLabel(b.category, locale), locale),
  );

  return (
    <footer className="mt-12 border-t bg-background px-4 pt-10 pb-6 text-sm text-muted-foreground sm:px-6 lg:px-10">
      <div className="mx-auto grid max-w-page gap-8 sm:grid-cols-2 lg:grid-cols-[1fr_2fr_1fr]">
        <nav aria-label={text.stores}>
          <p className={heading}>{text.stores}</p>
          <ul className="space-y-2">
            {STORE_PAGES.map((s) => (
              <li key={s.urlSlug}>
                <Link href={storePath(s)} prefetch={false} className={link}>
                  {s.name} {locale === "en" ? "deals" : s.dealWord}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label={text.categories}>
          <p className={heading}>{text.categories}</p>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            {categories.map((c) => (
              <li key={c.urlSlug}>
                <Link href={categoryPath(c)} prefetch={false} className={link}>
                  {categoryLabel(c.category, locale)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label={text.site}>
          <p className={heading}>{text.site}</p>
          <ul className="space-y-2">
            <li>
              <Link href="/" prefetch={false} className={link}>
                {text.all}
              </Link>
            </li>
            <li>
              <Link href="/aanbiedingen" prefetch={false} className={link}>
                {text.overview}
              </Link>
            </li>
            <li>
              <Link href={NEXT_WEEK_PATH} prefetch={false} className={link}>
                {text.nextWeek}
              </Link>
            </li>
            <li>
              <Link href={GUIDES.path} prefetch={false} className={link}>
                {locale === "en" ? GUIDES.nameEn : GUIDES.name}
              </Link>
            </li>
            <li>
              <Link href="/aanbiedingen#browse-about" prefetch={false} className={link}>
                {text.ai}
              </Link>
            </li>
            <li>
              <Link href="/privacy" prefetch={false} className={link}>
                {t("footer.privacy")}
              </Link>
            </li>
            <li>
              <button type="button" onClick={openCookieSettings} className={`${link} text-left`}>
                {t("footer.cookieSettings")}
              </button>
            </li>
          </ul>
        </nav>
      </div>

      {/* Shown once OWNER.contactEmail is filled in (config.ts). */}
      {OWNER.contactEmail && (
        <p className="mx-auto mt-8 max-w-page text-center sm:text-left">
          {text.report}{" "}
          <a href={`mailto:${OWNER.contactEmail}`} className={`${link} text-foreground`}>
            {OWNER.contactEmail}
          </a>
          .
        </p>
      )}

      <p className="mx-auto mt-8 max-w-page border-t pt-6 text-center sm:text-left">
        © {new Date().getFullYear()} {APP_NAME}. {t("footer.tagline")}
      </p>
    </footer>
  );
}
