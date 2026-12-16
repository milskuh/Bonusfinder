"use client";

// On /<categorie> (/groente): this week's offers in the category per store, with
// the lowest sale price and the largest discount (GSC indexing task I7, A5). The
// rows come from the server (getCategoryComparison), so the table is in the HTML;
// only the labels follow the language toggle. Gall & Gall, a drinks shop, has its
// own section under the supermarkets (CLAUDE.md: keep it apart when comparing
// supermarkets). A store links to its store × category page only when that page
// is indexable (the server passes the href).
import Link from "next/link";
import styles from "@/components/offers/offers-feed.module.css";
import { useLang } from "@/components/language-provider";
import { categoryLabel } from "@/lib/categories";
import { CATEGORY_PAGES } from "@/lib/seo";
import type { Category } from "@prisma/client";
import type { StoreComparisonRow } from "@/lib/queries/landing";

export type ComparisonRow = StoreComparisonRow & { href: string | null; drinksShop: boolean };

const euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });

export function CategoryComparison({ category, week, rows }: { category: Category; week: number; rows: ComparisonRow[] }) {
  const { locale } = useLang();
  if (rows.length === 0) return null;
  const en = locale === "en";
  const page = CATEGORY_PAGES.find((p) => p.category === category);
  const subject = en ? categoryLabel(category, "en").toLowerCase() : (page?.noun ?? categoryLabel(category, "nl").toLowerCase());
  const supermarkets = rows.filter((r) => !r.drinksShop);
  const shops = rows.filter((r) => r.drinksShop);
  const th = "px-3 py-2 text-left font-semibold";
  const td = "px-3 py-2";
  const num = "px-3 py-2 text-right tabular-nums";

  const row = (r: ComparisonRow) => (
    <tr key={r.slug} className="border-t">
      <th scope="row" className={`${td} text-left font-medium`}>
        {r.href ? (
          <Link prefetch={false} href={r.href} className="hover:underline">
            {r.name}
          </Link>
        ) : (
          r.name
        )}
      </th>
      <td className={num}>{r.count}</td>
      <td className={num}>{r.lowestPrice != null ? euro.format(r.lowestPrice) : "–"}</td>
      <td className={num}>{r.biggestDiscount != null ? `${r.biggestDiscount}%` : "–"}</td>
    </tr>
  );

  return (
    <section aria-labelledby="category-comparison" className="mx-auto max-w-page px-3 pb-4 sm:px-6 lg:px-10">
      <div className={styles.panel}>
        <h2 id="category-comparison" className="mb-1 text-base font-bold tracking-tight sm:text-lg">
          {en ? `${categoryLabel(category, "en")} deals by supermarket in week ${week}` : `Aanbiedingen voor ${subject} per supermarkt in week ${week}`}
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">
          {en
            ? `Per store: the number of ${subject} deals, the lowest sale price and the biggest discount among them.`
            : `Per winkel: het aantal aanbiedingen voor ${subject}, de laagste actieprijs en de hoogste korting daarbij.`}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className={th}>{en ? "Supermarket" : "Supermarkt"}</th>
                <th scope="col" className={`${th} text-right`}>{en ? "Deals" : "Aanbiedingen"}</th>
                <th scope="col" className={`${th} text-right`}>{en ? "Lowest sale price" : "Laagste actieprijs"}</th>
                <th scope="col" className={`${th} text-right`}>{en ? "Biggest discount" : "Hoogste korting"}</th>
              </tr>
            </thead>
            <tbody>{supermarkets.map(row)}</tbody>
            {shops.length > 0 && (
              <tbody>
                <tr className="border-t">
                  <th scope="rowgroup" colSpan={4} className={`${td} pt-4 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground`}>
                    {en ? "Drinks shop" : "Drankwinkel"}
                  </th>
                </tr>
                {shops.map(row)}
              </tbody>
            )}
          </table>
        </div>
      </div>
    </section>
  );
}
