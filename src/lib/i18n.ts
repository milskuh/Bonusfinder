// src/lib/i18n.ts
// Lightweight i18n: a NL/EN string dictionary, a `t()` lookup with {param}
// interpolation, locale-aware date formatting, and a rule-based translator for
// the structured deal text ("1+1 gratis" → "1+1 free", "2 VOOR 4.99" → "2 for
// 4.99"). Product names are translated separately by Claude (Product.nameEn);
// everything here is deterministic and needs no API.

export type Locale = "nl" | "en";
export const LOCALES: Locale[] = ["nl", "en"];
export const DEFAULT_LOCALE: Locale = "nl";

/** UI strings. Keys are shared; every key must exist in both languages. */
const DICT = {
  nl: {
    "nav.favorites": "Favorieten",
    "nav.basket": "Mandje",
    "nav.language": "Taal",
    "theme.toggle": "Wissel thema (nu: {mode})",
    "theme.light": "licht",
    "theme.dark": "donker",
    "theme.system": "systeem",
    "offers.title": "Supermarktaanbiedingen",
    "offers.subtitle": "Alle supermarktbonussen op één plek.",
    "offers.updated": "Laatst bijgewerkt:",
    "offers.source": "Bron:",
    "pagination.label": "Pagina's",
    "pagination.prev": "Vorige",
    "pagination.next": "Volgende",
    "pagination.page": "Pagina {n}",
    "offers.sourceStores": "Bron: de aanbiedingenpagina's van de supermarkten zelf.",
    "landing.figures": "{subject} in cijfers",
    "offers.count": "{n} actieve aanbiedingen",
    "offers.activePill": "{n} actief",
    "offers.upcomingPill": "{n} volgende week",
    "offers.liveLabel": "Nu actief",
    "offers.upcomingLabel": "Volgende week",
    "offers.countStores": "aanbiedingen bij {s} winkels",
    "offers.countThisWeek": "aanbiedingen deze week",
    "offers.countNextWeek": "aanbiedingen volgende week",
    "offers.loading": "Aanbiedingen laden…",
    "offers.empty": "Geen aanbiedingen in deze categorie.",
    "offers.emptySearch": "Geen aanbiedingen gevonden voor deze zoekopdracht.",
    "offers.emptyUpcoming": "De aanbiedingen voor volgende week zijn nog niet bekend — kom later terug.",
    "offers.end": "Geen aanbiedingen meer",
    "offers.loadError": "Kon de aanbiedingen niet laden. Probeer het zo opnieuw.",
    "timeframe.label": "Periode",
    "timeframe.current": "Deze week",
    "timeframe.upcoming": "Volgende week",
    "search.placeholder": "Zoek producten…",
    "search.clear": "Wis zoekopdracht",
    "sort.label": "Sorteer op",
    "sort.newest": "Nieuwste",
    // The default sort while searching: ordered by relevance (SEARCH_REDESIGN.md D2).
    "sort.relevance": "Beste match",
    "sort.discount": "Hoogste korting",
    "sort.price": "Laagste prijs",
    "sort.unitPrice": "Prijs per eenheid",
    "filter.all": "Alle",
    "filter.stores": "Winkels",
    "filter.categories": "Categorieën",
    "filter.prev": "Vorige categorieën",
    "filter.next": "Meer categorieën",
    "filter.prevStores": "Vorige winkels",
    "filter.nextStores": "Meer winkels",
    "catgroup.fresh": "Vers",
    "catgroup.pantry": "Voorraadkast",
    "catgroup.drinks": "Dranken",
    "catgroup.nonfood": "Non-food",
    "hero.prev": "Vorige deals",
    "hero.next": "Volgende deals",
    "card.bestDeal": "Beste deal",
    "card.bonus": "Bonus",
    "card.dealPrice": "Actieprijs",
    "card.noImage": "Geen afbeelding",
    "card.enlargePhoto": "Foto vergroten: {name}",
    "card.closePhoto": "Foto sluiten",
    "card.unitRange": "Prijs per {unit} hangt af van de verpakking",
    "card.perItemAt": "{price} per stuk bij {n}",
    "card.pricePerProduct": "Prijs verschilt per product",
    "card.validUntil": "Geldig t/m {date}",
    "card.validUntilShort": "t/m {date}",
    "card.validRange": "{from} t/m {until}",
    "card.cheaperFrom": "Goedkoper vanaf {date}:",
    "card.cheaperAt": "{price} bij {store}",
    "card.lowestSince": "Laagste actieprijs sinds {month}",
    "card.cheaperBefore": "Eerder goedkoper:",
    "card.cheaperBeforeAt": "{price} in {month}",
    "pager.prev": "Vorige",
    "pager.next": "Volgende",
    "pager.page": "Pagina {page} van {count}",
    "fav.add": "Voeg toe aan favorieten",
    "fav.remove": "Verwijder uit favorieten",
    "favorites.title": "Mijn favorieten",
    "favorites.none": "Geen actieve aanbieding",
    "favorites.cheapest": "Goedkoopst bij {market}",
    "favorites.empty": "Nog geen favorieten. Klik op het hartje bij een aanbieding om er een te bewaren.",
    "favorites.local": "Deze favorieten staan alleen op dit apparaat. Met een account zie je je favorieten en mandje op al je apparaten.",
    "fav.savedLocal": "Bewaard op dit apparaat. Log in om ze op al je apparaten te zien.",
    "fav.viewFavorites": "Bekijk je favorieten",
    "fav.localFull": "Op dit apparaat kun je tot 200 favorieten bewaren. Log in om er meer te bewaren.",
    "fav.merged": "Je favorieten van dit apparaat staan nu in je account.",
    "notice.close": "Sluiten",
    "basket.title": "Mijn mandje",
    "basket.local": "Dit mandje staat alleen op dit apparaat. Met een account zie je je favorieten en mandje op al je apparaten.",
    "basket.view": "Bekijk je mandje",
    "basket.localFull": "Op dit apparaat kun je tot 100 producten in je mandje bewaren. Log in om er meer te bewaren.",
    "basket.merged": "Je mandje van dit apparaat staat nu in je account.",
    "basket.empty": "Je mandje is leeg. Voeg producten toe met het mand-icoon op een aanbieding.",
    "basket.itemsTitle": "Boodschappenlijst",
    "basket.count": "{n} producten",
    "basket.add": "Voeg toe aan mandje",
    "basket.removeFromBasket": "Verwijder uit mandje",
    "basket.increase": "Meer",
    "basket.decrease": "Minder",
    "basket.optimizing": "Prijzen berekenen…",
    "basket.optimizeError": "Kon de goedkoopste combinatie niet berekenen.",
    "basket.multiStore.title": "Goedkoopst over winkels",
    "basket.multiStore.subtitle": "Elk product bij de goedkoopste winkel",
    "basket.multiStore.stores": "{n} winkels",
    "basket.multiStore.store": "{n} winkel",
    "basket.singleStore.title": "Goedkoopste enkele winkel",
    "basket.singleStore.subtitle": "Alles in één keer bij één winkel",
    "basket.singleStore.subtitlePartial": "Zoveel mogelijk bij één winkel",
    "basket.singleStore.missing": "Hier geen actieprijs voor:",
    "basket.total": "Totaal",
    "basket.coverage": "{covered} van {total} producten met een actieprijs",
    "basket.compare": "{amount} minder dan bij {store}, met de actieprijzen van nu",
    "basket.compareDetail": "Elk product bij de goedkoopste winkel, vergeleken met alles bij {store} ({percent}% minder).",
    "basket.noPricedItems": "Nog geen producten met een vergelijkbare prijs.",
    "basket.needsAttention": "Vraagt om aandacht",
    "basket.needsAttentionHint": "Deze producten tellen niet mee in de totalen.",
    "basket.noPrice": "Geen losse prijs",
    "basket.dealExtra": "+{n} door de actie",
    "basket.noOffer": "Geen actieve aanbieding",
    "auth.login": "Inloggen",
    "auth.signup": "Registreren",
    "consent.message": "We gebruiken analytische cookies (Google Analytics), alleen als je ze accepteert.",
    "consent.accept": "Accepteren",
    "consent.decline": "Weigeren",
    "footer.cookieSettings": "Cookie-instellingen",
    "footer.privacy": "Privacybeleid",
    "footer.tagline": "Alle supermarktaanbiedingen op één plek.",
    "consent.more": "Privacybeleid",
  },
  en: {
    "nav.favorites": "Favorites",
    "nav.basket": "Basket",
    "nav.language": "Language",
    "theme.toggle": "Switch theme (now: {mode})",
    "theme.light": "light",
    "theme.dark": "dark",
    "theme.system": "system",
    "offers.title": "Supermarket deals",
    "offers.subtitle": "All supermarket deals in one place.",
    "offers.updated": "Last updated:",
    "offers.source": "Source:",
    "pagination.label": "Pages",
    "pagination.prev": "Previous",
    "pagination.next": "Next",
    "pagination.page": "Page {n}",
    "offers.sourceStores": "Source: the supermarkets' own offer pages.",
    "landing.figures": "{subject} in numbers",
    "offers.count": "{n} active deals",
    "offers.activePill": "{n} active",
    "offers.upcomingPill": "{n} next week",
    "offers.liveLabel": "Live now",
    "offers.upcomingLabel": "Next week",
    "offers.countStores": "deals at {s} stores",
    "offers.countThisWeek": "deals this week",
    "offers.countNextWeek": "deals next week",
    "offers.loading": "Loading deals…",
    "offers.empty": "No deals in this category.",
    "offers.emptySearch": "No deals found for this search.",
    "offers.emptyUpcoming": "Next week's deals aren't published yet — check back later.",
    "offers.end": "No more offers",
    "offers.loadError": "Could not load the deals. Please try again shortly.",
    "timeframe.label": "Timeframe",
    "timeframe.current": "This week",
    "timeframe.upcoming": "Next week",
    "search.placeholder": "Search products…",
    "search.clear": "Clear search",
    "sort.label": "Sort by",
    "sort.newest": "Newest",
    "sort.relevance": "Best match",
    "sort.discount": "Highest discount",
    "sort.price": "Lowest price",
    "sort.unitPrice": "Unit price",
    "filter.all": "All",
    "filter.stores": "Stores",
    "filter.categories": "Categories",
    "filter.prev": "Previous categories",
    "filter.next": "More categories",
    "filter.prevStores": "Previous stores",
    "filter.nextStores": "More stores",
    "catgroup.fresh": "Fresh",
    "catgroup.pantry": "Pantry",
    "catgroup.drinks": "Drinks",
    "catgroup.nonfood": "Non-food",
    "hero.prev": "Previous deals",
    "hero.next": "Next deals",
    "card.bestDeal": "Best deal",
    "card.bonus": "Bonus",
    "card.dealPrice": "Deal price",
    "card.noImage": "No image",
    "card.enlargePhoto": "Enlarge photo: {name}",
    "card.closePhoto": "Close photo",
    "card.unitRange": "Price per {unit} depends on the pack size",
    "card.perItemAt": "{price} each, buy {n}",
    "card.pricePerProduct": "Price differs per product",
    "card.validUntil": "Valid until {date}",
    "card.validUntilShort": "until {date}",
    "card.validRange": "{from} – {until}",
    "card.cheaperFrom": "Cheaper from {date}:",
    "card.cheaperAt": "{price} at {store}",
    "card.lowestSince": "Lowest deal price since {month}",
    "card.cheaperBefore": "Cheaper before:",
    "card.cheaperBeforeAt": "{price} in {month}",
    "pager.prev": "Previous",
    "pager.next": "Next",
    "pager.page": "Page {page} of {count}",
    "fav.add": "Add to favorites",
    "fav.remove": "Remove from favorites",
    "favorites.title": "My favorites",
    "favorites.none": "No active deal",
    "favorites.cheapest": "Cheapest at {market}",
    "favorites.empty": "No favorites yet. Tap the heart on a deal to save one.",
    "favorites.local": "These favorites are only on this device. With an account you see your favorites and basket on all your devices.",
    "fav.savedLocal": "Saved on this device. Log in to see them on all your devices.",
    "fav.viewFavorites": "View your favorites",
    "fav.localFull": "You can save up to 200 favorites on this device. Log in to save more.",
    "fav.merged": "Your favorites from this device are now in your account.",
    "notice.close": "Close",
    "basket.title": "My basket",
    "basket.local": "This basket is only on this device. With an account you see your favorites and basket on all your devices.",
    "basket.view": "View your basket",
    "basket.localFull": "You can keep up to 100 products in your basket on this device. Log in to keep more.",
    "basket.merged": "Your basket from this device is now in your account.",
    "basket.empty": "Your basket is empty. Add products with the basket icon on a deal.",
    "basket.itemsTitle": "Shopping list",
    "basket.count": "{n} products",
    "basket.add": "Add to basket",
    "basket.removeFromBasket": "Remove from basket",
    "basket.increase": "Increase",
    "basket.decrease": "Decrease",
    "basket.optimizing": "Calculating prices…",
    "basket.optimizeError": "Couldn't work out the cheapest combination.",
    "basket.multiStore.title": "Cheapest across stores",
    "basket.multiStore.subtitle": "Each product at its cheapest store",
    "basket.multiStore.stores": "{n} stores",
    "basket.multiStore.store": "{n} store",
    "basket.singleStore.title": "Cheapest single store",
    "basket.singleStore.subtitle": "Everything in one trip",
    "basket.singleStore.subtitlePartial": "As much as possible in one store",
    "basket.singleStore.missing": "No deal price here for:",
    "basket.total": "Total",
    "basket.coverage": "{covered} of {total} products with a deal price",
    "basket.compare": "{amount} less than at {store}, with today's deal prices",
    "basket.compareDetail": "Each product at its cheapest store, compared with everything at {store} ({percent}% less).",
    "basket.noPricedItems": "No products with a comparable price yet.",
    "basket.needsAttention": "Needs attention",
    "basket.needsAttentionHint": "These items aren't included in the totals.",
    "basket.noPrice": "No single price",
    "basket.dealExtra": "+{n} with the deal",
    "basket.noOffer": "No active deal",
    "auth.login": "Log in",
    "auth.signup": "Sign up",
    "consent.message": "We use analytics cookies (Google Analytics), only if you accept them.",
    "consent.accept": "Accept",
    "consent.decline": "Decline",
    "footer.cookieSettings": "Cookie settings",
    "footer.privacy": "Privacy policy",
    "footer.tagline": "All supermarket deals in one place.",
    "consent.more": "Privacy policy",
  },
} as const;

export type TKey = keyof (typeof DICT)["nl"];

/** Translate a UI key, interpolating {param} placeholders. */
export function t(locale: Locale, key: TKey, params?: Record<string, string | number>): string {
  let s: string = DICT[locale][key] ?? DICT.nl[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) s = s.replace(`{${k}}`, String(v));
  }
  return s;
}

/**
 * Short date in the viewer's locale, e.g. "4 aug" (nl) / "4 Aug" (en). Always
 * in Dutch time: offers run on Dutch calendar days, and the server (UTC) and the
 * browser must print the same day or the server-rendered offer cards mismatch
 * on hydration.
 */
export function formatShortDate(locale: Locale, date: Date): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "nl-NL", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Amsterdam",
  }).format(date);
}

/**
 * A month in the viewer's locale, e.g. "september" (nl) / "September" (en), with
 * the year when it isn't this year's ("december 2026"). Dutch time, like
 * formatShortDate.
 */
export function formatMonth(locale: Locale, date: Date, now: Date = new Date()): string {
  const tag = locale === "en" ? "en-GB" : "nl-NL";
  const year = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "Europe/Amsterdam" }).format(d);
  return new Intl.DateTimeFormat(tag, {
    month: "long",
    ...(year(date) !== year(now) && { year: "numeric" }),
    timeZone: "Europe/Amsterdam",
  }).format(date);
}

// --- Deal-text (offerText) translation, rule-based -------------------------

const UNIT_NL_EN: Record<string, string> = {
  stuk: "piece", stuks: "pieces", pak: "pack", kuip: "tub", bus: "can",
  fles: "bottle", flessen: "bottles", zak: "bag", emmer: "bucket",
  beker: "cup", rol: "roll", pot: "jar", blik: "tin", doos: "box",
};

/**
 * Translate the structured Dutch promo label to English. Returns the original
 * string when no rule matches, so it degrades gracefully. NL deal text is
 * usually uppercase ("2 VOOR 4.99"); we normalise to sentence-ish English.
 */
export function translateOfferText(text: string | null, locale: Locale): string | null {
  if (!text || locale === "nl") return text;
  const s = text.trim();
  const lower = s.toLowerCase();

  // "1+1 gratis", "2 + 1 gratis"
  let m = lower.match(/^(\d+)\s*\+\s*(\d+)\s*gratis$/);
  if (m) return `${m[1]}+${m[2]} free`;

  // "3 voor 5.00" / "2 voor 4.99"
  m = lower.match(/^(\d+)\s*voor\s*([\d.,]+)$/);
  if (m) return `${m[1]} for ${m[2]}`;

  // "voor 2.99"
  m = lower.match(/^voor\s*([\d.,]+)$/);
  if (m) return `for ${m[1]}`;

  // "25% korting"
  m = lower.match(/^([\d.,]+)\s*%\s*korting$/);
  if (m) return `${m[1]}% off`;

  // "1.50 euro korting"; "€ 1,50 korting", as formatDealLabel writes it
  m = lower.match(/^([\d.,]+)\s*euro\s*korting$/) ?? lower.match(/^€\s*([\d.,]+)\s*korting$/);
  if (m) return `€${m[1]} off`;

  // "2 stapelen tot 50%"
  m = lower.match(/^(\d+)\s*stapelen\s*tot\s*([\d.,]+)\s*%$/);
  if (m) return `buy ${m[1]}, up to ${m[2]}% off`;

  // "2e halve prijs" / "halve prijs"
  if (/halve\s*prijs/.test(lower)) return lower.replace(/(\d+)e\s*halve\s*prijs/, "$1nd half price").replace(/^halve prijs$/, "half price");

  // "per <unit> 2.99"
  m = lower.match(/^per\s+([a-z]+)\s*([\d.,]+)$/);
  if (m && UNIT_NL_EN[m[1]]) return `per ${UNIT_NL_EN[m[1]]} ${m[2]}`;

  // "op=op" / "op = op" — very common on Dirk cards
  if (/^op\s*=\s*op$/.test(lower)) return "While stocks last";

  // bare "gratis" / "bonus"
  if (lower === "gratis") return "free";
  if (lower === "bonus") return "Bonus";

  return text; // no rule matched — keep the original
}
