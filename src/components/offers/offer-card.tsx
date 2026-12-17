"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, Star, Tag, TrendingDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useLang } from "@/components/language-provider";
import { SupermarketLogo } from "./supermarket-logo";
import { FavoriteButton } from "./favorite-button";
import { BasketButton } from "./basket-button";
import { PhotoZoom } from "./photo-zoom";
import { CategoryIcon } from "./category-icon";
import type { OfferListItem } from "@/hooks/use-offers";
import { ProductName } from "@/components/product-name";
import { displayName } from "@/lib/product-name";
import { lastValidMoment } from "@/lib/seo";
import { offerHref } from "@/lib/offer-link";
import { formatMonth } from "@/lib/i18n";
import { offerImages } from "@/lib/offer-image";

const euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
const twoDecimals = new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * "€ 0,15–0,34 / stuk"; one figure when both ends round to the same cents. On a
 * narrow phone card it breaks before "/ stuk", never inside the range.
 */
function UnitRange({ range }: { range: { low: number; high: number; of: string } }) {
  const low = euro.format(range.low);
  const price = euro.format(range.high) === low ? low : `${low}–${twoDecimals.format(range.high)}`;
  return (
    <>
      <span className="whitespace-nowrap">{price}</span>{" "}
      <span className="whitespace-nowrap">/ {range.of}</span>
    </>
  );
}

/** Split a price into whole + ",cc" cents for the raised-cents shelf label. */
function splitEuro(value: number): { whole: string; cents: string } {
  const [whole, cents] = value.toFixed(2).split(".");
  return { whole, cents: "," + cents };
}

/**
 * Discount badges are colour-tiered by magnitude so a big markdown pops harder
 * than a small one. Higher discount = brighter, more saturated red; small ones
 * recede in deep red. The top tier adds a light-red halo for extra punch. White
 * badge text stays ≥4.5:1 on every tier (red-600 through red-900 all clear it).
 * Breakpoints: <10 / 10–25 / 25–50 / 50–60 / ≥60 %.
 */
function discountBadgeBg(pct: number): string {
  if (pct >= 60) return "bg-red-600 ring-2 ring-red-400";
  if (pct >= 50) return "bg-red-600";
  if (pct >= 25) return "bg-red-700";
  if (pct >= 10) return "bg-red-800";
  return "bg-red-900";
}

/**
 * How urgently a card's photo loads: "high" for the first card on the page
 * (the likely LCP image), "eager" for the rest of the first row, lazy otherwise.
 */
export type ImagePriority = "high" | "eager" | "lazy";

/**
 * Product photo filling the square image panel (absolute inset), alongside the
 * card's overlays. object-contain so nothing crops; a skeleton while it loads.
 * `srcs` is best first (src/lib/offer-image.ts): a link that fails to load hands
 * over to the next, and when none is left the category's icon stands in, so a
 * missing or dead photo never breaks the layout or looks like an error.
 */
function ProductImage({
  srcs,
  category,
  alt,
  emptyLabel,
  zoomLabel,
  closeLabel,
  compact = false,
  priority = "lazy",
}: {
  srcs: string[];
  category: string;
  alt: string;
  emptyLabel: string;
  zoomLabel: string;
  closeLabel: string;
  compact?: boolean;
  priority?: ImagePriority;
}) {
  const [at, setAt] = useState(0);
  const src = srcs[at] ?? null;
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(
    src ? "loading" : "error",
  );
  const fail = () => {
    if (at + 1 < srcs.length) {
      setAt(at + 1);
      setStatus("loading");
    } else {
      setStatus("error");
    }
  };
  // A server-rendered photo can finish loading (or failing) before React
  // hydrates and attaches onLoad/onError; read its state once on mount instead.
  const imgRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) {
      if (img.naturalWidth > 0) setStatus("loaded");
      else fail();
    }
    // Only on mount: later links get their onLoad/onError attached in time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {src && status !== "error" && (
        // Plain lazy <img>: product image hosts vary per source (and can change),
        // so we skip a next/image allowlist and lean on onError for a clean
        // fallback instead.
        // eslint-disable-next-line @next/next/no-img-element
        // width/height give the browser the (square) box before the photo
        // arrives; CSS sizes it to the plate.
        <img
          key={src}
          ref={imgRef}
          src={src}
          alt={alt}
          width={400}
          height={400}
          loading={priority === "lazy" ? "lazy" : "eager"}
          fetchPriority={priority === "high" ? "high" : undefined}
          decoding="async"
          onLoad={() => setStatus("loaded")}
          onError={fail}
          className={`absolute inset-0 h-full w-full object-contain transition-[transform,opacity] duration-500 ease-out group-hover:scale-105 ${
            compact ? "p-2" : "p-3 sm:p-6"
          } ${status === "loaded" ? "opacity-100" : "opacity-0"}`}
        />
      )}
      {/* Only once the photo is there: a dead URL has nothing to enlarge. */}
      {src && status === "loaded" && (
        <PhotoZoom src={src} alt={alt} label={zoomLabel} closeLabel={closeLabel} />
      )}
      {status === "loading" && <Skeleton className="absolute inset-0 h-full w-full" />}
      {status === "error" && (
        <div
          role="img"
          aria-label={emptyLabel}
          className="absolute inset-0 grid place-items-center"
        >
          <span
            className={`grid place-items-center rounded-full bg-white/80 text-neutral-400 shadow-sm ring-1 ring-neutral-200 ${
              compact ? "size-14" : "size-16 sm:size-24"
            }`}
          >
            <CategoryIcon category={category} className={compact ? "size-7" : "size-8 sm:size-11"} />
          </span>
        </div>
      )}
    </>
  );
}

/**
 * Price as a shelf label: small €, large whole number, small raised cents. With
 * no sale price (e.g. "1+1 gratis", "25% korting") the deal text leads instead.
 * A struck-through original sits beside the sale price when one is present.
 * A deal on several products at different prices (AH "1 euro korting" on six
 * kinds of chicken) shows both ends: "€ 2,59 –5,25", struck "€ 3,59–6,25".
 */
function PriceTag({
  sale,
  original,
  saleMax = null,
  originalMax = null,
  lead,
}: {
  sale: number | null;
  original: number | null;
  saleMax?: number | null;
  originalMax?: number | null;
  lead: string;
}) {
  if (sale == null) {
    return (
      <div className="text-base font-bold tracking-tight text-card-foreground sm:text-xl">
        {lead}
      </div>
    );
  }
  const { whole, cents } = splitEuro(sale);
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <div className="flex items-start tracking-tight tabular-nums text-card-foreground">
        <span className="mt-0.5 text-sm font-semibold sm:text-base">€</span>
        <span className="text-2xl leading-none font-extrabold sm:text-3xl">{whole}</span>
        <span className="mt-0.5 text-base font-bold sm:text-lg">{cents}</span>
        {saleMax != null && saleMax > sale && (
          <span className="mt-0.5 ml-0.5 text-base font-bold whitespace-nowrap sm:text-lg">
            –{twoDecimals.format(saleMax)}
          </span>
        )}
      </div>
      {original != null && (
        <span className="text-xs whitespace-nowrap text-muted-foreground line-through tabular-nums sm:text-sm">
          {originalMax != null && originalMax > original
            ? `${euro.format(original)}–${twoDecimals.format(originalMax)}`
            : euro.format(original)}
        </span>
      )}
    </div>
  );
}

export function OfferCard({
  offer,
  // The Top-deals hero is already framed as "the biggest deals", so it suppresses
  // the per-card "Beste deal" star to avoid repeating the same signal on every card.
  hideBestBadge = false,
  // Compact form for the horizontal hero strip: a short (3:2) image plate instead
  // of the tall square, so the strip takes far less vertical space and the main
  // deal grid rises toward the fold.
  compact = false,
  // First row of the page: load the photo right away (see ImagePriority).
  imagePriority = "lazy",
}: {
  offer: OfferListItem;
  hideBestBadge?: boolean;
  compact?: boolean;
  imagePriority?: ImagePriority;
}) {
  const { t, locale, formatDate, offerText } = useLang();

  const sale = offer.salePrice != null ? Number(offer.salePrice) : null;
  const original = offer.originalPrice != null ? Number(offer.originalPrice) : null;
  // A deal on several products at different prices: the highest of each.
  const saleMax = offer.salePriceMax != null ? Number(offer.salePriceMax) : null;
  const originalMax = offer.originalPriceMax != null ? Number(offer.originalPriceMax) : null;
  const priceRange = (sale != null && saleMax != null && saleMax > sale) || (original != null && originalMax != null && originalMax > original);
  const discount = offer.discountPercent ?? 0;
  // For a not-yet-started (next-week) offer the end date alone is ambiguous, so
  // show the full "from t/m until" window; a running offer keeps the compact
  // "t/m until" (its start is already in the past).
  const validFrom = new Date(offer.validFrom);
  const validUntil = new Date(offer.validUntil);
  // The last valid day, as the page text says it ("t/m 13 december"): AH ends
  // its week at Sunday 23:59 UTC, which is already Monday in Dutch time.
  const lastDay = lastValidMoment(validUntil);
  const isUpcoming = validFrom.getTime() > Date.now();
  const dealText = offerText(offer.offerText);
  // The English name (brand part + product) when the site is in English and a
  // translation exists; otherwise the original Dutch name.
  const productName = displayName(offer.product, locale).full;
  const productLabel = <ProductName product={offer.product} locale={locale} />;
  // This store's own page for the deal (never another store's; see offer-link.ts).
  const href = offerHref(offer);
  // One price over several pack sizes ("Pak 16 of 36 stuks") shows a range.
  const range = offer.unitPriceRange ?? null;
  const unit = range
    ? <UnitRange range={range} />
    : offer.pricePerUnit && offer.pricePerUnitOf
      ? `${euro.format(Number(offer.pricePerUnit))} / ${offer.pricePerUnitOf}`
      : null;
  // A deal you only get by buying more than one: what one item then costs
  // ("€ 2,50 per stuk bij 2" for "2 voor 5,00" or "1+1 gratis" at 4,99).
  const perItem =
    offer.dealMinQuantity != null && offer.dealMinQuantity > 1 && offer.itemPrice != null
      ? t("card.perItemAt", { price: euro.format(Number(offer.itemPrice)), n: offer.dealMinQuantity })
      : null;
  // No single sale price → the price area leads with the deal text ("1+1
  // gratis"), else the discount, else a neutral "Bonus".
  const priceLead = dealText ?? (discount > 0 ? `-${discount}%` : t("card.bonus"));
  // "1 euro korting" over several prices is 16% off one product and 28% off
  // another: the store's own words say it better than the smallest percentage.
  const badgeText = priceRange && offer.dealKind === "amount_off" && dealText ? dealText : null;
  // The same product, cheaper in a published folder that starts later (only
  // set on this week's feed; see src/lib/cheaper-later.ts). Left off the
  // compact top-deals cards: at 128 px it takes three lines there, and the
  // same offers are in the grid below.
  const later = !isUpcoming && !compact ? offer.cheaperLater : null;
  // What this store's own price history says about the deal (this week's feed
  // only; see src/lib/history-note.ts). Off the compact cards, like `later`.
  const note = !isUpcoming && !compact ? offer.historyNote : null;

  return (
    <div className="group relative flex h-full flex-col overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-border transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-xl">
      {/* Product photos always sit on a light "lightbox" plate so cut-out and
          white-background images read consistently. In dark mode the plate is
          dimmed to a mid neutral (not near-white) so it's a deliberate photo
          surface rather than a glowing rectangle inside the dark card. */}
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-neutral-50 to-neutral-100 dark:from-neutral-200 dark:to-neutral-300 ${
          compact ? "aspect-[3/2]" : "aspect-[4/3] sm:aspect-square"
        }`}
      >
        <ProductImage
          srcs={offerImages(offer)}
          category={offer.product.category}
          alt={productName}
          emptyLabel={t("card.noImage")}
          zoomLabel={t("card.enlargePhoto", { name: productName })}
          closeLabel={t("card.closePhoto")}
          compact={compact}
          priority={imagePriority}
        />

        <div className="absolute top-2 left-2 sm:top-3 sm:left-3">
          <SupermarketLogo supermarket={offer.supermarket} />
        </div>
        <div className="absolute top-2 right-2 flex flex-col gap-1.5 sm:top-3 sm:right-3 sm:gap-2">
          <FavoriteButton productId={offer.product.id} className="size-8 sm:size-10" />
          <BasketButton productId={offer.product.id} className="size-8 sm:size-10" />
        </div>

        <div className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3">
          {discount > 0 && !badgeText ? (
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] font-bold tabular-nums text-white shadow-md sm:px-2.5 sm:py-1.5 sm:text-sm ${discountBadgeBg(
                discount,
              )}`}
            >
              <TrendingDown className="size-3 sm:size-3.5" strokeWidth={2.5} aria-hidden />
              {`-${discount}%`}
            </span>
          ) : (
            dealText && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-neutral-900 px-1.5 py-1 text-[10px] font-semibold text-white shadow-md sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-sm">
                <Tag className="size-3 sm:size-3.5" strokeWidth={2.5} aria-hidden />
                {dealText}
              </span>
            )
          )}
        </div>
      </div>

      <div
        className={`flex flex-1 flex-col gap-1 ${
          compact ? "p-2" : "p-2 sm:gap-2 sm:p-3"
        }`}
      >
        {offer.isBestDeal && !hideBestBadge && (
          <span className="inline-flex w-fit items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 sm:px-2 sm:text-xs">
            <Star className="size-3 fill-amber-500 text-amber-500" aria-hidden />
            {t("card.bestDeal")}
          </span>
        )}

        {/* Always a heading, so every product name is a landmark for AT (some
            cards have a deep-link, some don't); the link, when present, wraps
            inside the heading rather than replacing it. */}
        <h3
          className={`line-clamp-2 min-h-8 text-xs leading-snug font-medium text-card-foreground ${
            compact ? "" : "sm:min-h-10 sm:text-sm"
          }`}
        >
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              {productLabel}
            </a>
          ) : (
            productLabel
          )}
        </h3>

        <div className="mt-auto pt-1">
          <PriceTag sale={sale} original={original} saleMax={saleMax} originalMax={originalMax} lead={priceLead} />
          {later && (
            // Two parts, the second never broken: on a 143 px phone card that
            // is two tidy lines, on a wider card one.
            <p className="mt-1 text-[11px] leading-snug text-brand sm:text-xs dark:text-brand-light">
              <span className="font-semibold">
                {t("card.cheaperFrom", { date: formatDate(new Date(later.validFrom)) })}
              </span>{" "}
              <span className="whitespace-nowrap">
                {t("card.cheaperAt", {
                  price: euro.format(Number(later.price)),
                  store: later.supermarket.name,
                })}
              </span>
            </p>
          )}
          {note?.kind === "lowest" && (
            <p className="mt-1 text-[11px] leading-snug font-semibold text-brand sm:text-xs dark:text-brand-light">
              {t("card.lowestSince", { month: formatMonth(locale, new Date(note.since)) })}
            </p>
          )}
          {note?.kind === "cheaperBefore" && (
            // Neutral, not brand green: it says the deal is not the best one.
            // Two parts like `later`, the second never broken.
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground sm:text-xs">
              <span className="font-semibold">{t("card.cheaperBefore")}</span>{" "}
              <span className="whitespace-nowrap">
                {t("card.cheaperBeforeAt", {
                  price: euro.format(Number(note.price)),
                  month: formatMonth(locale, new Date(note.at)),
                })}
              </span>
            </p>
          )}
        </div>
        {priceRange && !perItem && (
          // Same place and size as perItem: a range is several products' prices.
          <p className="-mt-0.5 truncate text-[11px] font-medium text-muted-foreground sm:-mt-1.5 sm:text-xs">
            {t("card.pricePerProduct")}
          </p>
        )}
        {perItem && (
          // Pulled up against the price (the column gap is 4 px, 8 px from sm).
          <p className="-mt-0.5 truncate text-[11px] font-medium tabular-nums text-muted-foreground sm:-mt-1.5 sm:text-xs">
            {perItem}
          </p>
        )}

        <div className="mt-1 flex items-center justify-between border-t border-border pt-1.5 text-[11px] text-muted-foreground sm:mt-2 sm:pt-2.5 sm:text-xs">
          <span className="tabular-nums" title={range ? t("card.unitRange", { unit: range.of }) : undefined}>{unit ?? " "}</span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Calendar className="size-3 shrink-0" aria-hidden />
            {isUpcoming
              ? t("card.validRange", {
                  from: formatDate(validFrom),
                  until: formatDate(lastDay),
                })
              : t("card.validUntilShort", { date: formatDate(lastDay) })}
          </span>
        </div>
      </div>
    </div>
  );
}
