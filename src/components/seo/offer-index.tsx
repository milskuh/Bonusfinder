// src/components/seo/offer-index.tsx
// Below the feed on /<winkel>, /<categorie> and /<winkel>/<categorie>: every
// current offer of the page as one plain table, rendered on the server. The feed
// above shows the first 24 offers and loads the rest while you scroll, which
// crawlers and AI assistants don't do; this table puts all of them in the HTML.
// It sits in a closed <details>, so it doesn't push the FAQ and links down for
// someone who browses the feed, and it ships no client JavaScript. Dutch only:
// the page's search language; the FAQ below has the English version.
import styles from "@/components/offers/offers-feed.module.css";
import type { OfferIndexRow } from "@/lib/offer-index";

export function OfferIndex({
  rows,
  title,
  showStore,
  truncated,
}: {
  rows: OfferIndexRow[];
  /** What the page is about, e.g. "Albert Heijn bonus deze week". */
  title: string;
  /** False on a page about one store, where the column would repeat one name. */
  showStore: boolean;
  /** True when the list was cut at OFFER_INDEX_MAX. */
  truncated: boolean;
}) {
  if (rows.length === 0) return null;
  const count = rows.length;
  const word = count === 1 ? "aanbieding" : "aanbiedingen";
  const heading = truncated ? `De eerste ${count} aanbiedingen in één lijst` : `Alle ${count} ${word} in één lijst`;

  return (
    <div className="mx-auto max-w-6xl px-3 pb-4 sm:px-6 sm:pb-6">
      <details className={`${styles.panel} group`}>
        <summary className="cursor-pointer list-none">
          <h2 className="inline text-base font-bold tracking-tight sm:text-lg">
            {heading}
          </h2>
          <span className="ml-2 text-sm text-muted-foreground group-open:hidden">Toon lijst</span>
          <span className="ml-2 hidden text-sm text-muted-foreground group-open:inline">Verberg lijst</span>
        </summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              {title}: {count} {word}
            </caption>
            <thead className="text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="py-2 pr-3 font-medium">Product</th>
                {showStore && <th scope="col" className="py-2 pr-3 font-medium">Winkel</th>}
                <th scope="col" className="py-2 pr-3 font-medium">Actie</th>
                <th scope="col" className="py-2 pr-3 font-medium">Prijs</th>
                <th scope="col" className="py-2 font-medium">Geldig t/m</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b last:border-0 align-top">
                  <td className="py-1.5 pr-3">{r.name}</td>
                  {showStore && <td className="py-1.5 pr-3 whitespace-nowrap">{r.store}</td>}
                  <td className="py-1.5 pr-3">{r.deal ?? "–"}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums">{r.price ?? "–"}</td>
                  <td className="py-1.5 whitespace-nowrap">{r.until}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {truncated && (
            <p className="mt-2 text-sm text-muted-foreground">
              Er zijn meer aanbiedingen dan deze lijst toont. Gebruik de zoekbalk hierboven om de rest te vinden.
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
