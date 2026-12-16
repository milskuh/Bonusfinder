"use client";

// Below the feed on /volgende-week: per supermarket whether next week's offers
// are online (with a link to its own /<winkel>/volgende-week page), then the
// FAQ. Both languages come from the server (allStoresNextWeekCopy); only the
// pick follows the language toggle. Links don't prefetch (a burst of page
// prefetches overloads the DB).
import Link from "next/link";
import styles from "@/components/offers/offers-feed.module.css";
import { useLang } from "@/components/language-provider";
import type { Faq } from "@/lib/landing-copy";

export interface NextWeekStoreRow {
  name: string;
  /** The store's own next-week page. */
  href: string;
  /** Next week's offers online at the store; 0 while its folder isn't out. */
  online: number;
  nl: string;
  en: string;
}

export function NextWeekStores({ stores, faq }: { stores: NextWeekStoreRow[]; faq: { nl: Faq; en: Faq } }) {
  const { locale } = useLang();
  const en = locale === "en";
  const items = faq[locale];

  return (
    <div className="mx-auto max-w-page space-y-4 px-3 pb-8 sm:space-y-6 sm:px-6 lg:px-10">
      <section aria-labelledby="next-week-stores" className={styles.panel}>
        <h2 id="next-week-stores" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
          {en ? "Next week by supermarket" : "Volgende week per supermarkt"}
        </h2>
        <ul className="divide-y">
          {stores.map((s) => (
            <li key={s.href} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
              <Link prefetch={false} href={s.href} className="font-medium text-foreground hover:underline">
                {en ? `${s.name} next week` : `${s.name} volgende week`}
              </Link>
              <span className={s.online > 0 ? "font-medium text-foreground" : "text-muted-foreground"}>
                {en ? s.en : s.nl}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {items.length > 0 && (
        <section aria-labelledby="next-week-faq" className={styles.panel}>
          <h2 id="next-week-faq" className="mb-3 text-base font-bold tracking-tight sm:text-lg">
            {en ? "Questions about next week's deals" : "Veelgestelde vragen over de aanbiedingen van volgende week"}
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
