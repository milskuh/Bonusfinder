// src/lib/next-week.ts
// The words of /<winkel>/volgende-week: title, description, H1 and the answer
// block. With next week's offers online they name the week, the dates and the
// count. Before that they give next week's dates, worked out from the store's
// current folder (the next one starts the day after it ends and runs as long),
// and say when the store usually publishes its new folder (only where the
// store says so, StorePage.nextWeekOnline). Pure.
import type { NextWeekData } from "@/lib/queries/landing";
import type { LandingIntro } from "@/lib/landing-intro";
import { SCRAPE_FREQUENCY } from "@/lib/config";
import { dayNL, dayRangeLabel, isoWeek, metaDescription, metaTitle, type StorePage } from "@/lib/seo";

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
    nl: `Bonusfinder haalt de aanbiedingen ${SCRAPE_FREQUENCY.nl} op bij ${store.name}.`,
    en: `Bonusfinder collects the deals from ${store.name} ${SCRAPE_FREQUENCY.en}.`,
  };

  // Offers that have not started yet may still start this week (Lidl's
  // Thursday deals): those are not next week's.
  const thisWeek = isoWeek(dayNL(now));
  const dated = data.total > 0 && data.usualFrom && data.usualUntil;
  if (dated && isoWeek(data.usualFrom!) !== thisWeek) {
    const week = isoWeek(data.usualFrom!);
    const rangeNl = dayRangeLabel(data.usualFrom!, data.usualUntil!, "nl");
    const rangeEn = dayRangeLabel(data.usualFrom!, data.usualUntil!, "en");
    const n = data.total;
    const offersNl = n === 1 ? "aanbieding" : "aanbiedingen";
    const what = store.dealWord === "bonus" ? `bonus${offersNl}` : offersNl;
    return {
      online: true,
      // "AH bonus volgende week (14 t/m 20 december) | Bonusfinder"
      title: metaTitle(`${phrase} volgende week (${rangeNl.replace(/ \d{4}$/, "")})`, `${phrase} volgende week`),
      description: metaDescription(
        `${phrase} volgende week: ${n} acties van ${rangeNl}, met prijzen en kortingen op een rij.`,
        [`${SCRAPE_FREQUENCY.nl.charAt(0).toUpperCase()}${SCRAPE_FREQUENCY.nl.slice(1)} bijgewerkt.`],
      ),
      intro: {
        week,
        nl: {
          h1: `${store.name} ${store.dealWord} volgende week: ${rangeNl}`,
          answer: `${store.name} heeft voor volgende week (week ${week}, ${rangeNl}) al ${n.toLocaleString("nl-NL")} ${what} online. ${source.nl}`,
        },
        en: {
          h1: `${store.name} deals next week: ${rangeEn}`,
          answer: `${store.name} already has ${n.toLocaleString("en-GB")} ${n === 1 ? "deal" : "deals"} online for next week (week ${week}, ${rangeEn}). ${source.en}`,
        },
      },
    };
  }

  // Not online yet: the dates of the folder after the current one, when there is one.
  const when = store.nextWeekOnline;
  const next = nextFolderWindow(currentFolder);
  const nextWeek = next ? isoWeek(next.from) : isoWeek(dayNL(new Date(now.getTime() + WEEK_MS)));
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
          [`Bekijk tot die tijd de ${store.name} aanbiedingen van deze week op Bonusfinder.`, "Bekijk tot die tijd de aanbiedingen van deze week."],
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
