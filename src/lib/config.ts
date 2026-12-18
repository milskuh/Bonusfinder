/**
 * App-wide branding constants — single source of truth for the visible
 * product name, identical in NL/EN. The owner's rule (16 December 2026): the
 * brand is written as it is spoken, three words: "Check de bonus" when it stands
 * alone, starts a sentence or follows the title separator ("… | Check de
 * bonus"), "check de bonus" anywhere else. Only the domain is one word: checkdebonus.nl.
 */
export const APP_NAME = "Check de bonus";

/** The brand inside a sentence. */
export const APP_NAME_IN_TEXT = "check de bonus";

/**
 * Who runs Check de bonus: the data controller on /privacy and the contact address
 * in the footer. One place, so the pages can't disagree.
 *
 * TODO(eigenaar): vul de juridische naam, het contactadres en (indien van
 * toepassing) het KvK-nummer in. Zolang een waarde null is, toont de site geen
 * placeholder: de privacypagina noemt dan "Check de bonus" als verantwoordelijke en
 * laat de contactzinnen weg, en de footer toont geen e-mailadres.
 */
/**
 * How often the offers are fetched: the schedule of .github/workflows/daily-scrape.yml
 * (three runs a day). Every page that says so reads it from here.
 */
export const SCRAPE_FREQUENCY = { nl: "drie keer per dag", en: "three times a day" } as const;

/** When the privacy policy last changed (YYYY-MM-DD): shown on /privacy and its sitemap lastmod. */
export const PRIVACY_UPDATED = "2026-12-18";

export const OWNER: {
  legalName: string | null;
  contactEmail: string | null;
  kvk: string | null;
  country: string;
} = {
  legalName: null,
  contactEmail: null,
  kvk: null,
  country: "Nederland",
};

/** Separator between a page title and the brand: a plain pipe, no dashes. */
export const TITLE_SEPARATOR = " | ";

/**
 * Google cuts titles off at roughly 60 characters on desktop (it measures
 * pixels, so this is approximate). 63 since the brand became "Check de bonus":
 * two characters longer than "CheckDeBonus", but about as wide on screen (two
 * narrow spaces, one capital instead of three). At 63 every page keeps the title it had, with only
 * the brand swapped (the same 46-character cut-off before the brand).
 */
export const TITLE_MAX = 63;

/** Google's snippet shows roughly 155 characters of a meta description. */
export const DESCRIPTION_MAX = 155;

/**
 * Homepage / default `<title>`. Leads with the target keyword
 * ("supermarktaanbiedingen") and ends with the brand; under TITLE_MAX.
 */
export const APP_TITLE_DEFAULT = "Supermarktaanbiedingen deze week | Check de bonus";

/**
 * Homepage meta description. Opens with the brand, so Google can use it for
 * searches on the name instead of a paragraph from the page, then the target
 * keyword and the store names people search for; at most DESCRIPTION_MAX characters.
 */
export const APP_DESCRIPTION =
  "Check de bonus zet alle supermarkt aanbiedingen van deze week op één plek: de AH bonus en de acties van Jumbo, Lidl, Aldi, Dirk, PLUS en meer.";

/**
 * Canonical, absolute site origin (no trailing slash). Drives `metadataBase`,
 * the sitemap and robots.txt so Google indexes one canonical host. Override per
 * environment with NEXT_PUBLIC_SITE_URL (e.g. a Vercel preview URL); defaults to
 * the production domain.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://checkdebonus.nl"
).replace(/\/$/, "");
