"use client";

// /<winkel>/volgende-week before next week's offers are online (GSC indexing
// task I5): the store's offers this week with the biggest discount, as the
// normal product cards, and a link to the store page. Without a store (on
// /volgende-week) the same across the supermarkets, with a link to the feed.
// The offers come from the server (getTopThisWeek), so the cards are in the
// HTML; only the labels follow the language toggle.
import Link from "next/link";
import styles from "@/components/offers/offers-feed.module.css";
import { OfferCard } from "@/components/offers/offer-card";
import { useLang } from "@/components/language-provider";
import type { OfferListItem } from "@/hooks/use-offers";
import { storeByDbSlug, storePath } from "@/lib/seo";

export function ThisWeekPreview({
  storeSlug,
  offers,
  total,
}: {
  /** The store, or none for every supermarket. */
  storeSlug?: string;
  offers: OfferListItem[];
  /** All of the store's offers this week, for the link. */
  total?: number;
}) {
  const { locale } = useLang();
  const store = storeSlug ? storeByDbSlug(storeSlug) : undefined;
  if ((storeSlug && !store) || offers.length === 0) return null;
  const en = locale === "en";
  const count = (total ?? 0).toLocaleString(en ? "en-GB" : "nl-NL");
  const what = store?.dealWord === "bonus" ? "bonusaanbiedingen" : "aanbiedingen";

  const text = store
    ? {
        h2: en ? `Biggest ${store.name} discounts this week` : `De grootste ${store.name} kortingen van deze week`,
        intro: en
          ? `Until next week's deals are online: the ${offers.length} ${store.name} deals with the biggest discount that run now.`
          : `Tot de aanbiedingen van volgende week online staan: de ${offers.length} ${store.name} ${what} met de hoogste korting die nu lopen.`,
        href: storePath(store),
        link: en ? `All ${count} ${store.name} deals this week` : `Alle ${count} ${store.name} ${what} van deze week`,
      }
    : {
        h2: en ? "Biggest discounts this week" : "De grootste kortingen van deze week",
        intro: en
          ? `Until next week's deals are online: the ${offers.length} supermarket deals with the biggest discount that run now.`
          : `Tot de aanbiedingen van volgende week online staan: de ${offers.length} supermarktaanbiedingen met de hoogste korting die nu lopen.`,
        href: "/",
        link: en ? "All deals this week" : "Alle aanbiedingen van deze week",
      };

  return (
    <section aria-labelledby="this-week-preview" className="mx-auto max-w-page px-3 pb-4 sm:px-6 lg:px-10">
      <div className={styles.panel}>
        <h2 id="this-week-preview" className="mb-1 text-base font-bold tracking-tight sm:text-lg">
          {text.h2}
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">{text.intro}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-3 lg:gap-4 xl:grid-cols-4">
          {offers.map((offer) => (
            <OfferCard key={offer.id} offer={offer} />
          ))}
        </div>
        <p className="mt-4 text-sm">
          <Link prefetch={false} href={text.href} className="font-medium text-foreground hover:underline">
            {text.link}
          </Link>
        </p>
      </div>
    </section>
  );
}
