// src/lib/next-week.ts
// The words of /<winkel>/volgende-week: title, description, H1 and the answer
// block. With next week's offers online they name the week, the dates and the
// count. Before that they give next week's dates, worked out from the store's
// current folder (the next one starts the day after it ends and runs as long),
// and say when the store usually publishes its new folder (only where the
// store says so, StorePage.nextWeekOnline). Pure. Also the words of
// /volgende-week, every supermarket at once (allStoresNextWeekCopy).
import type { NextWeekData, StoreUpcoming } from "@/lib/queries/landing";
import type { LandingIntro } from "@/lib/landing-intro";
import type { Faq } from "@/lib/landing-copy";
import { SCRAPE_FREQUENCY } from "@/lib/config";
import {
  STORE_PAGES,
  dayNL,
  dayRangeLabel,
  isSupermarket,
  isoWeek,
  listLabel,
  metaDescription,
  metaTitle,
  type StorePage,
} from "@/lib/seo";

export interface NextWeekCopy {
  title: string;
  description: string;
  intro: LandingIntro;
  /** Whether next week's offers are online. */
  online: boolean;
}

const WEEK_MS = 7 * 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

/** YYYY-MM-DD plus `days`. */
const addDays = (ymd: string, days: number) =>
  new Date(Date.parse(`${ymd}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The folder after the store's current weekly one: it starts the day after the
 * current one ends and runs as many days. Null without a current folder, and for
 * a folder longer than a week (Gall & Gall's ran from 23 November to 13 December
 * 2026): that one says nothing about when the next starts or how long it runs.
 */
export function nextFolderWindow(current: { from: string; until: string } | null | undefined) {
  if (!current) return null;
  const days = Math.round((Date.parse(current.until) - Date.parse(current.from)) / DAY_MS);
  if (days > 6) return null;
  const from = addDays(current.until, 1);
  return { from, until: addDays(from, days) };
}

/**
 * The ISO week a folder belongs to: the week of its middle day, which holds
 * most of its days. Dirk's Sunday-to-Saturday folder of 20 to 26 December 2026
 * is week 52, not week 51 (its Sunday); Lidl's Thursday-to-Sunday deals stay in
 * the week they start in.
 */
export const folderWeek = (w: { from: string; until: string }) =>
  isoWeek(addDays(w.from, Math.floor(Math.round((Date.parse(w.until) - Date.parse(w.from)) / DAY_MS) / 2)));

/**
 * `currentFolder`: the store's current folder (getLandingData's usualFrom and
 * usualUntil), for next week's dates before its offers are online.
 */
export function nextWeekCopy(
  store: StorePage,
  data: NextWeekData,
  now = new Date(),
  currentFolder?: { from: string; until: string } | null,
): NextWeekCopy {
  const phrase = store.searchPhrase ?? `${store.name} aanbiedingen`;
  const source = {
    nl: `Check de bonus haalt de aanbiedingen ${SCRAPE_FREQUENCY.nl} op bij ${store.name}.`,
    en: `Check de bonus collects the deals from ${store.name} ${SCRAPE_FREQUENCY.en}.`,
  };

  // Offers that have not started yet may still be this week's (Lidl's
  // Thursday deals): those are not next week's.
  const thisWeek = isoWeek(dayNL(now));
  const dated = data.total > 0 && data.usualFrom && data.usualUntil;
  const upcoming = dated ? { from: data.usualFrom!, until: data.usualUntil! } : null;
  if (upcoming && folderWeek(upcoming) !== thisWeek) {
    const week = folderWeek(upcoming);
    const rangeNl = dayRangeLabel(data.usualFrom!, data.usualUntil!, "nl");
    const rangeEn = dayRangeLabel(data.usualFrom!, data.usualUntil!, "en");
    const n = data.total;
    const offersNl = n === 1 ? "aanbieding" : "aanbiedingen";
    const what = store.dealWord === "bonus" ? `bonus${offersNl}` : offersNl;
    return {
      online: true,
      // "AH bonus volgende week (14 t/m 20 december) | Check de bonus"
      title: metaTitle(`${phrase} volgende week (${rangeNl.replace(/ \d{4}$/, "")})`, `${phrase} volgende week`),
      description: metaDescription(
        `${phrase} volgende week: ${n} acties van ${rangeNl}, met prijzen en kortingen op een rij.`,
        [`${SCRAPE_FREQUENCY.nl.charAt(0).toUpperCase()}${SCRAPE_FREQUENCY.nl.slice(1)} bijgewerkt.`],
      ),
      intro: {
        week,
        nl: {
          h1: `${store.name} ${store.dealWord} volgende week: week ${week}, ${rangeNl}`,
          answer: `${store.name} heeft voor volgende week (week ${week}, ${rangeNl}) al ${n.toLocaleString("nl-NL")} ${what} online. ${source.nl}`,
        },
        en: {
          h1: `${store.name} deals next week: week ${week}, ${rangeEn}`,
          answer: `${store.name} already has ${n.toLocaleString("en-GB")} ${n === 1 ? "deal" : "deals"} online for next week (week ${week}, ${rangeEn}). ${source.en}`,
        },
      },
    };
  }

  // Not online yet: the dates of the folder after the current one, when there is one.
  const when = store.nextWeekOnline;
  // A folder that would mostly fall in this week is not next week's: the
  // current folder's dates were off (a short side folder).
  const folder = nextFolderWindow(currentFolder);
  const next = folder && folderWeek(folder) !== thisWeek ? folder : null;
  const nextWeek = next ? folderWeek(next) : isoWeek(dayNL(new Date(now.getTime() + WEEK_MS)));
  const datesNl = next ? ` (week ${nextWeek}, ${dayRangeLabel(next.from, next.until, "nl")})` : "";
  const datesEn = next ? ` (week ${nextWeek}, ${dayRangeLabel(next.from, next.until, "en")})` : "";
  // Offers starting later this week, when there are any.
  const n = data.total;
  const laterNl = dated
    ? `Wel staan er al ${n.toLocaleString("nl-NL")} ${n === 1 ? "aanbieding" : "aanbiedingen"} klaar die later deze week beginnen (${dayRangeLabel(data.usualFrom!, data.usualUntil!, "nl")}).`
    : "";
  const laterEn = dated
    ? `${n.toLocaleString("en-GB")} ${n === 1 ? "deal that starts" : "deals that start"} later this week (${dayRangeLabel(data.usualFrom!, data.usualUntil!, "en")}) ${n === 1 ? "is" : "are"} already online.`
    : "";
  const withLater = (first: string, later: string) => (later ? `${first} ${later}` : first);
  return {
    online: false,
    title: metaTitle(`${phrase} volgende week`),
    description: when
      ? metaDescription(
          `${phrase} volgende week: ${store.name} publiceert de nieuwe folder meestal op ${when.nl}.`,
          [`Bekijk tot die tijd de ${store.name} aanbiedingen van deze week op check de bonus.`, "Bekijk tot die tijd de aanbiedingen van deze week."],
        )
      : metaDescription(
          `${phrase} volgende week: zodra ${store.name} de nieuwe folder publiceert, staan de aanbiedingen op deze pagina.`,
        ),
    intro: {
      week: nextWeek,
      nl: {
        // "Albert Heijn bonus volgende week: week 51, 14 t/m 20 december 2026"
        h1: next
          ? `${store.name} ${store.dealWord} volgende week: week ${nextWeek}, ${dayRangeLabel(next.from, next.until, "nl")}`
          : `${store.name} ${store.dealWord} volgende week`,
        answer: withLater(
          `De ${store.name} aanbiedingen van volgende week${datesNl} staan nog niet online.` +
            (when
              ? ` ${store.name} publiceert de nieuwe folder meestal op ${when.nl}.`
              : ` Zodra ${store.name} de nieuwe folder publiceert, staan ze op deze pagina.`),
          laterNl,
        ),
      },
      en: {
        h1: next
          ? `${store.name} deals next week: week ${nextWeek}, ${dayRangeLabel(next.from, next.until, "en")}`
          : `${store.name} deals next week`,
        answer: withLater(
          `Next week's ${store.name} deals${datesEn} are not online yet.` +
            (when
              ? ` ${store.name} usually publishes the new flyer on ${when.en}.`
              : ` As soon as ${store.name} publishes the new flyer, they appear on this page.`),
          laterEn,
        ),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// /volgende-week: every supermarket's next week on one page
// ---------------------------------------------------------------------------

/** One supermarket's line on /volgende-week. */
export interface StoreNextWeekStatus {
  store: StorePage;
  /** Next week's offers online at the store; 0 while its new folder isn't out. */
  online: number;
  nl: string;
  en: string;
}

export interface AllStoresNextWeekCopy extends NextWeekCopy {
  /** Every supermarket, in STORE_PAGES order. Gall & Gall (a drinks shop) is left out. */
  stores: StoreNextWeekStatus[];
  faq: { nl: Faq; en: Faq };
}

const enList = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
const noYear = (label: string) => label.replace(/ \d{4}$/, "");

/**
 * "Albert Heijn publiceert de nieuwe folder meestal op vrijdagmiddag rond 13.00
 * uur, Dirk op vrijdag om 18.00 uur en Hoogvliet op zaterdag." Only stores that
 * name a moment themselves (StorePage.nextWeekOnline). Null when there are none.
 */
function whenSentence(stores: StorePage[]): { nl: string; en: string } | null {
  const known = stores.filter((s) => s.nextWeekOnline);
  if (!known.length) return null;
  const [first, ...rest] = known;
  return {
    nl: `${listLabel([
      `${first.name} publiceert de nieuwe folder meestal op ${first.nextWeekOnline!.nl}`,
      ...rest.map((s) => `${s.name} op ${s.nextWeekOnline!.nl}`),
    ])}.`,
    en: `${enList([
      `${first.name} usually publishes the new flyer on ${first.nextWeekOnline!.en}`,
      ...rest.map((s) => `${s.name} on ${s.nextWeekOnline!.en}`),
    ])}.`,
  };
}

/**
 * The words of /volgende-week. A store counts as online for next week the way
 * nextWeekCopy decides it: it has offers that have not started yet, and their
 * usual start is in a later week than today (Lidl's Thursday deals start later
 * this week and are not next week's). Pure.
 */
export function allStoresNextWeekCopy(upcoming: StoreUpcoming[], now = new Date()): AllStoresNextWeekCopy {
  const thisWeek = isoWeek(dayNL(now));
  const week = isoWeek(dayNL(new Date(now.getTime() + WEEK_MS)));

  const stores: StoreNextWeekStatus[] = STORE_PAGES.filter(isSupermarket).map((store) => {
    const u = upcoming.find((x) => x.slug === store.dbSlug);
    const nextWeek = u && u.total > 0 && u.usualFrom && u.usualUntil && folderWeek({ from: u.usualFrom, until: u.usualUntil }) !== thisWeek;
    if (nextWeek) {
      const n = u.total;
      return {
        store,
        online: n,
        nl: `${n.toLocaleString("nl-NL")} ${n === 1 ? "aanbieding" : "aanbiedingen"} online, ${noYear(dayRangeLabel(u.usualFrom!, u.usualUntil!, "nl"))}`,
        en: `${n.toLocaleString("en-GB")} ${n === 1 ? "deal" : "deals"} online, ${noYear(dayRangeLabel(u.usualFrom!, u.usualUntil!, "en"))}`,
      };
    }
    const when = store.nextWeekOnline;
    return {
      store,
      online: 0,
      nl: when ? `Nog niet online. Meestal op ${when.nl}.` : "Nog niet online.",
      en: when ? `Not online yet. Usually on ${when.en}.` : "Not online yet.",
    };
  });

  const online = stores.filter((s) => s.online > 0);
  const waiting = stores.filter((s) => s.online === 0);
  const total = online.reduce((sum, s) => sum + s.online, 0);
  const totalNl = total.toLocaleString("nl-NL");
  const totalEn = total.toLocaleString("en-GB");
  const onlineNames = online.map((s) => s.store.name);
  const expected = whenSentence(waiting.map((s) => s.store));
  const source = {
    nl: `Check de bonus haalt de aanbiedingen ${SCRAPE_FREQUENCY.nl} op.`,
    en: `Check de bonus collects the deals ${SCRAPE_FREQUENCY.en}.`,
  };

  const answer = online.length
    ? {
        nl: [
          `Voor volgende week (week ${week}) staan al ${totalNl} ${total === 1 ? "aanbieding" : "aanbiedingen"} online, van ${listLabel(onlineNames)}.`,
          expected?.nl ?? null,
          source.nl,
        ],
        en: [
          `${totalEn} ${total === 1 ? "deal is" : "deals are"} already online for next week (week ${week}), from ${enList(onlineNames)}.`,
          expected?.en ?? null,
          source.en,
        ],
      }
    : {
        nl: [
          `De aanbiedingen van volgende week (week ${week}) staan nog bij geen enkele supermarkt online.`,
          expected?.nl ?? null,
          "Zodra een folder uit is, staan de aanbiedingen op deze pagina.",
        ],
        en: [
          `No supermarket has its deals for next week (week ${week}) online yet.`,
          expected?.en ?? null,
          "As soon as a flyer is out, its deals appear on this page.",
        ],
      };
  const sentences = (parts: Array<string | null>) => parts.filter(Boolean).join(" ");

  // FAQ: when the folders come out (every store, online or not), and which are online now.
  const allWhen = whenSentence(stores.map((s) => s.store));
  const unknown = stores.filter((s) => !s.store.nextWeekOnline).map((s) => s.store.name);
  const faq = {
    nl: [
      {
        q: "Wanneer staan de supermarktaanbiedingen van volgende week online?",
        a: sentences([
          allWhen?.nl ?? null,
          unknown.length ? `Voor ${listLabel(unknown)} is geen vast moment bekend; hun aanbiedingen staan hier zodra de folder er is.` : null,
        ]),
      },
      {
        q: "Welke supermarkten hebben de aanbiedingen van volgende week al online?",
        a: online.length
          ? `${listLabel(online.map((s) => `${s.store.name} (${s.online.toLocaleString("nl-NL")})`))}, samen ${totalNl} ${total === 1 ? "aanbieding" : "aanbiedingen"}.`
          : "Nog geen enkele. Zodra een supermarkt de nieuwe folder publiceert, staan de aanbiedingen op deze pagina.",
      },
    ],
    en: [
      {
        q: "When are next week's supermarket deals online?",
        a: sentences([
          allWhen?.en ?? null,
          unknown.length ? `${enList(unknown)} name no fixed moment; their deals appear here as soon as the flyer is out.` : null,
        ]),
      },
      {
        q: "Which supermarkets have next week's deals online already?",
        a: online.length
          ? `${enList(online.map((s) => `${s.store.name} (${s.online.toLocaleString("en-GB")})`))}, ${totalEn} ${total === 1 ? "deal" : "deals"} in all.`
          : "None yet. As soon as a supermarket publishes its new flyer, the deals appear on this page.",
      },
    ],
  };

  return {
    online: online.length > 0,
    // With "(week 51)" it no longer fits TITLE_MAX; the H1 carries the week.
    title: metaTitle("Supermarkt aanbiedingen volgende week", "Aanbiedingen volgende week"),
    description: online.length
      ? metaDescription(
          `Supermarkt aanbiedingen volgende week (week ${week}): ${totalNl} acties van ${listLabel(onlineNames)} staan al online.`,
          "Per supermarkt zie je wanneer de nieuwe folder uitkomt.",
        )
      : metaDescription(
          `Supermarkt aanbiedingen volgende week (week ${week}): per supermarkt wanneer de nieuwe folder online komt.`,
          "Tot die tijd vind je hier de aanbiedingen van deze week.",
        ),
    intro: {
      week,
      nl: { h1: `Supermarkt aanbiedingen volgende week (week ${week})`, answer: sentences(answer.nl) },
      en: { h1: `Supermarket deals next week (week ${week})`, answer: sentences(answer.en) },
    },
    stores,
    faq,
  };
}
