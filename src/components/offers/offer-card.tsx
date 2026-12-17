"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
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
import { supermarketBrand } from "@/lib/supermarkets";
import { parseDeal, type DealKind } from "@/lib/deal";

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
          // multiply: a photo's own white background takes on the store's
          // tinted plate instead of showing as a white box on it.
          className={`absolute inset-0 h-full w-full object-contain mix-blend-multiply transition-[transform,opacity] duration-500 ease-out group-hover:scale-105 ${
            compact ? "px-2.5 pt-6 pb-1.5 sm:px-3 sm:pt-7" : "px-4 pt-9 pb-3 sm:px-7 sm:pt-11 sm:pb-5"
          } ${status === "loaded" ? "opacity-100" : "opacity-0"}`}
        />
      )}
      {/* Only once the photo is there: a dead URL has nothing to enlarge. */}
      {src && status === "loaded" && (
        <PhotoZoom src={src} alt={alt} label={zoomLabel} closeLabel={closeLabel} />
      )}
      {status === "loading" && <Skeleton className="absolute inset-0 h-full w-full rounded-none bg-black/5" />}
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
 * The price, big and on one run ("€0,99"), with the struck-through original
 * under it when there is one. With no sale price (e.g. "1+1 gratis", "25%
 * korting") the deal text leads instead.
 */
/** Deal kinds (lib/deal.ts) whose text is itself a saving, shown in red. */
const SAVING_KINDS: ReadonlySet<DealKind> = new Set<DealKind>([
  "multi_buy",
  "free_items",
  "half_price",
  "percent_off",
  "amount_off",
  "tiered",
  "weight_price",
  "unknown",
]);

/** A deal text that limits who gets the price (a membership, a card, an app). */
const CONDITION = /premium|lidmaatschap|\blid\b|bonuskaart|klantenkaart|\bapp\b|alleen online|online only/i;

/**
 * The main price (or, without one, the deal text) on the card's price line. A
 * deal on several products at different prices (AH "1 euro korting" on six
 * kinds of chicken) adds the top of its range smaller: "€2,59–5,25".
 */
function PriceTag({
  sale,
  saleMax = null,
  lead,
  compact,
}: {
  sale: number | null;
  saleMax?: number | null;
  lead: string;
  compact: boolean;
}) {
  return sale == null ? (
    <div className={`min-w-0 leading-tight font-bold tracking-[-0.025em] ${compact ? "text-sm sm:text-base" : "text-base sm:text-[22px]"}`}>
      {lead}
    </div>
  ) : saleMax != null && saleMax > sale ? (
    // A range shares the line with the badge: smaller, and on a card too narrow
    // for both ends ("€14,99–33,99" beside "-€5" on a phone) it breaks after
    // the dash rather than running under the badge.
    <div
      className={`min-w-0 leading-[1.05] font-bold tracking-[-0.035em] tabular-nums ${
        compact ? "text-[13px] sm:text-[15px]" : "text-[16px] sm:text-[21px]"
      }`}
    >
      <span className="whitespace-nowrap">
        €{splitEuro(sale).whole}
        {splitEuro(sale).cents}–
      </span>
      <wbr />
      <span className="whitespace-nowrap">{twoDecimals.format(saleMax)}</span>
    </div>
  ) : (
    <div
      className={`min-w-0 leading-none font-bold tracking-[-0.035em] whitespace-nowrap tabular-nums ${
        compact ? "text-[17px] sm:text-xl" : "text-[23px] sm:text-[30px]"
      }`}
    >
      €{splitEuro(sale).whole}
      {splitEuro(sale).cents}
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
  // another: the euros off ("-€1") say it better than the smallest percentage.
  const amountDeal = priceRange && offer.dealKind === "amount_off" ? parseDeal(offer.offerText, null) : null;
  const badgeText =
    amountDeal?.kind === "amount_off"
      ? `-€${Number.isInteger(amountDeal.amountOff) ? amountDeal.amountOff : twoDecimals.format(amountDeal.amountOff)}`
      : null;
  // The same product, cheaper in a published folder that starts later (only
  // set on this week's feed; see src/lib/cheaper-later.ts). Left off the
  // compact top-deals cards: at 128 px it takes three lines there, and the
  // same offers are in the grid below.
  const later = !isUpcoming && !compact ? offer.cheaperLater : null;
  // What this store's own price history says about the deal (this week's feed
  // only; see src/lib/history-note.ts). Off the compact cards, like `later`.
  const note = !isUpcoming && !compact ? offer.historyNote : null;

  // The block beside the price. Red is for a saving only: the discount, or a
  // deal text that is one ("1+1 gratis", "2 voor 3,99", "2e halve prijs", "1 euro
  // korting"). A label that is no saving ("Op=Op", "Nieuw") gets a grey tag; a
  // text that only restates the price or its unit ("per stuk", "per pak",
  // "6-pack 6,99", "vanaf 9,99") gets nothing, since a red "per stuk" reads as a
  // deal that isn't there. Left out when the price area already leads with the
  // same words.
  const kind = (offer.dealKind ?? parseDeal(offer.offerText, null).kind) as DealKind;
  const textTone = dealText == null ? null : SAVING_KINDS.has(kind) ? "deal" : kind === "label" ? "label" : null;
  // A deal the store publishes without its regular price (Lidl, Aldi's
  // specials, much of Dirk) and without a deal text: a grey "Actieprijs", so it
  // reads as the store's deal price rather than as a card with nothing on it.
  const percentBadge = discount > 0 && !badgeText;
  const badge = percentBadge
    ? `-${discount}%`
    : (badgeText ?? (textTone ? dealText : sale != null ? t("card.dealPrice") : null));
  const badgeTone = percentBadge || badgeText ? "deal" : (textTone ?? "label");
  // "-30%" and "-€1" are one short line in the big block; deal words get two smaller lines.
  const bigBadge = percentBadge || badgeText != null;
  // Who gets the price, when not everyone does ("Met Premium-lidmaatschap" at
  // Gall & Gall): beside a discount the deal text isn't in the block, so it gets
  // its own line under the price, or a -25% reads as a price for everyone.
  const condition = discount > 0 && dealText && CONDITION.test(dealText) ? dealText : null;
  const showBadge = badge != null && !(sale == null && priceLead === badge);
  const dateLabel = isUpcoming
    ? t("card.validRange", { from: formatDate(validFrom), until: formatDate(lastDay) })
    : t("card.validUntilShort", { date: formatDate(lastDay) });
  const bestDeal = offer.isBestDeal && !hideBestBadge;
  const bestDealLabel = (
    <>
      <Check className="size-3 shrink-0 sm:size-3.5" strokeWidth={3} aria-hidden />
      {t("card.bestDeal")}
    </>
  );

  return (
    <div
      className={`group relative flex h-full flex-col rounded-[18px] bg-card p-1.5 text-card-foreground transition-[translate,box-shadow] duration-300 ease-out hover:-translate-y-0.5 hover:shadow-[0_10px_30px_rgba(20,32,26,0.08)] sm:rounded-[22px] sm:p-2 ${
        // Top deals sit on a white card of their own: a hairline keeps them apart.
        compact ? "ring-1 ring-black/[0.07] ring-inset dark:ring-white/10" : ""
      }`}
    >
      {/* The photo sits on a plate in a light tint of the store's own colour
          (supermarkets.ts), so the store reads at a glance. In dark mode the
          plate is dimmed a little so it doesn't glow inside the dark card. */}
      <div
        className={`relative overflow-hidden rounded-[13px] sm:rounded-2xl dark:brightness-90 ${
          compact ? "aspect-[3/2]" : "aspect-[4/3] sm:aspect-square"
        }`}
        style={{ backgroundColor: supermarketBrand(offer.supermarket.slug).tint }}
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

        <div className="absolute top-1.5 left-1.5 sm:top-2.5 sm:left-2.5">
          <SupermarketLogo
            supermarket={offer.supermarket}
            className={`ring-2 ring-white ${compact ? "size-[22px] sm:size-6" : "size-6 sm:size-7"}`}
          />
        </div>
        <div
          className={`absolute flex flex-col ${
            compact ? "top-1 right-1 gap-1" : "top-1 right-1 gap-1 sm:top-2 sm:right-2 sm:gap-1.5"
          }`}
        >
          <FavoriteButton
            productId={offer.product.id}
            className={`border-0 shadow-none ${compact ? "size-7" : "size-8 sm:size-9"}`}
          />
          <BasketButton
            productId={offer.product.id}
            className={`border-0 shadow-none ${compact ? "size-7" : "size-8 sm:size-9"}`}
          />
        </div>
      </div>

      <div
        className={`flex flex-1 flex-col ${
          compact ? "gap-1.5 px-1 pt-2 pb-0.5 sm:px-1.5 sm:pt-2.5" : "gap-1 px-1 pt-2.5 pb-0.5 sm:gap-1.5 sm:px-2 sm:pt-3.5 sm:pb-1"
        }`}
      >
        {!compact && (
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground sm:text-[12.5px]">
            <span className="truncate">
              {offer.supermarket.name} · {dateLabel}
            </span>
            {bestDeal && (
              <span className="ml-auto hidden shrink-0 items-center gap-1 font-semibold text-brand sm:inline-flex dark:text-brand-light">
                {bestDealLabel}
              </span>
            )}
          </div>
        )}

        {/* Always a heading, so every product name is a landmark for AT (some
            cards have a deep-link, some don't); the link, when present, wraps
            inside the heading rather than replacing it. */}
        <h3
          className={`line-clamp-2 leading-snug font-medium ${
            compact ? "min-h-[2.75em] text-xs sm:text-[13px]" : "min-h-[2.75em] text-[13px] sm:text-[15.5px]"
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

        {/* The price line: the price and its badge, both centred on one line of
            fixed height (the height of a % badge), straight under the two-line
            title. So in every card the price and the badge sit at the same
            height, whatever comes below them (struck price, per-item price,
            notes); spare room collects above the unit line at the bottom. */}
        <div
          className={`flex items-center justify-between gap-2 ${
            compact ? "min-h-[22px] sm:min-h-[27px]" : "mt-1 min-h-[29px] sm:mt-1.5 sm:min-h-10"
          }`}
        >
          <PriceTag sale={sale} saleMax={saleMax} lead={priceLead} compact={compact} />
          {showBadge && (
            // Every badge is the same block: the height of the price line, the
            // text centred in it. "-42%" on one line; deal words ("2e halve
            // prijs", "1+1 gratis") smaller, on at most two lines.
            <span
              className={`flex shrink-0 items-center justify-center text-center font-bold tabular-nums ${
                badgeTone === "deal" ? "bg-deal text-white" : "bg-muted text-foreground/70"
              } ${
                bigBadge
                  ? compact
                    ? "h-[22px] rounded-lg px-1.5 text-sm leading-none tracking-[-0.02em] sm:h-[27px] sm:rounded-[9px] sm:px-2 sm:text-[17px]"
                    : "h-[29px] rounded-[9px] px-2 text-[17px] leading-none tracking-[-0.02em] sm:h-10 sm:rounded-xl sm:px-[11px] sm:text-2xl"
                  : compact
                    ? "min-h-[22px] max-w-[64px] rounded-lg px-1.5 py-0.5 text-[10px] leading-[1.1] sm:min-h-[27px] sm:max-w-[76px] sm:text-[11px]"
                    : "min-h-[29px] max-w-[70px] rounded-[9px] px-[7px] py-0.5 text-[11px] leading-[1.1] sm:min-h-10 sm:max-w-[92px] sm:rounded-xl sm:px-2.5 sm:text-sm"
              }`}
            >
              <span className={bigBadge ? undefined : "line-clamp-2"}>{badge}</span>
            </span>
          )}
        </div>
        {original != null && (
          <p className="-mt-0.5 text-[11px] leading-none text-muted-foreground line-through tabular-nums sm:text-[13px]">
            {originalMax != null && originalMax > original
              ? `${euro.format(original)}–${twoDecimals.format(originalMax)}`
              : euro.format(original)}
          </p>
        )}
        {priceRange && (
          // A range is several products' prices, not one product's.
          <p className="truncate text-[11px] font-medium text-muted-foreground sm:text-xs">
            {t("card.pricePerProduct")}
          </p>
        )}
        {condition && (
          <p className="text-[11px] leading-snug font-medium text-foreground/80 sm:text-xs">{condition}</p>
        )}
        {perItem && (
          <p className="truncate text-[11px] font-medium tabular-nums text-muted-foreground sm:text-xs">
            {perItem}
          </p>
        )}
        {later && (
          // Two parts, the second never broken: on a phone card that is two
          // tidy lines, on a wider card one.
          <p className="text-[11px] leading-snug text-brand sm:text-xs dark:text-brand-light">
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
          <p className="text-[11px] leading-snug font-semibold text-brand sm:text-xs dark:text-brand-light">
            {t("card.lowestSince", { month: formatMonth(locale, new Date(note.since)) })}
          </p>
        )}
        {note?.kind === "cheaperBefore" && (
          // Neutral, not brand green: it says the deal is not the best one.
          <p className="text-[11px] leading-snug text-muted-foreground sm:text-xs">
            <span className="font-semibold">{t("card.cheaperBefore")}</span>{" "}
            <span className="whitespace-nowrap">
              {t("card.cheaperBeforeAt", {
                price: euro.format(Number(note.price)),
                month: formatMonth(locale, new Date(note.at)),
              })}
            </span>
          </p>
        )}

        {compact ? (
          <p className="mt-auto text-[11px] text-muted-foreground sm:text-xs">{dateLabel}</p>
        ) : (
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-muted-foreground sm:pt-2.5 sm:text-[12.5px]">
            <span className="tabular-nums" title={range ? t("card.unitRange", { unit: range.of }) : undefined}>
              {unit ?? " "}
            </span>
            {bestDeal && (
              <span className="inline-flex items-center gap-1 font-semibold text-brand sm:hidden dark:text-brand-light">
                {bestDealLabel}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
