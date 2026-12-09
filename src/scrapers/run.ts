// src/scrapers/run.ts
// CLI entry point for the scrapers. Run via `npm run db:scrape`.
//
//   npm run db:scrape                 # run every source, write to the DB
//   npm run db:scrape -- hoogvliet    # run one source by slug
//   npm run db:scrape -- --dry        # scrape + print a summary, no DB writes
//
//   npm run db:scrape -- --dry --dump offers.json   # also write every offer's evidence to a file
// Flags and slugs can be combined, e.g. `-- hoogvliet --dry`.
import { hoogvliet } from "./sources/hoogvliet";
import { albertHeijn } from "./sources/albert-heijn";
import { jumbo } from "./sources/jumbo";
import { aldi } from "./sources/aldi";
import { lidl } from "./sources/lidl";
import { dirk } from "./sources/dirk";
import { dekamarkt } from "./sources/dekamarkt";
import { gall } from "./sources/gall";
import { plus } from "./sources/plus";
import { vomar } from "./sources/vomar";
import { appendFileSync, writeFileSync } from "node:fs";
import { persistOffers } from "./persist";
import { labelVerdict, MAPPED_STORES } from "./taxonomy";
import type { Scraper } from "./types";

const SCRAPERS: Scraper[] = [hoogvliet, albertHeijn, jumbo, aldi, lidl, dirk, dekamarkt, gall, plus, vomar];

// Scrapers left OUT of a full run (i.e. when no slug args are given). Vomar's
// OCR/vision folder reader isn't production-ready, so it must not run in the
// scheduled/prod scrape — but it stays in SCRAPERS so it can still be exercised
// explicitly with `npm run db:scrape -- vomar`. Remove the slug here to re-enable.
const DISABLED_BY_DEFAULT = new Set<string>(["vomar"]);

// Freshness assertion (see DAILY_SCRAPE.md §5 G11 / §8). A healthy store always
// returns offers; a store that returns fewer than its floor is almost certainly
// dead — a changed site layout or a blocked request — not a genuinely empty ad.
// When that happens we DON'T persist (an empty scrape must never overwrite a
// store's live offers) and we set a non-zero exit code so the nightly job goes
// RED instead of silently publishing an emptied feed. The exit code below is
// what turns a "green but empty" run into an alert.
//
// Default floor is 1, i.e. any store returning 0 offers fails. Raise a store's
// floor here if you want to also catch a partial collapse (e.g. a scraper that
// normally finds ~250 but returns 3). Keep floors conservative to avoid false
// alarms on a genuinely lighter ad week.
const MIN_OFFERS: Record<string, number> = {};
const DEFAULT_MIN_OFFERS = 1;
const minOffersFor = (slug: string) => MIN_OFFERS[slug] ?? DEFAULT_MIN_OFFERS;

// Best-effort stores: allowed to fail without failing the whole nightly run.
// Gall's WAF returns 403 to datacenter IPs (works locally, blocks GitHub
// Actions), so it can't be scraped reliably from CI. Its offers are alcohol-only
// and multi-week, so brief staleness is harmless. When a best-effort store errors
// or comes up short we report it and leave its live offers intact, but DO NOT set
// a non-zero exit code — the run still goes green on the strict stores. Every
// other store remains fatal-on-failure. Refresh Gall manually (`db:scrape gall`)
// from a residential IP when needed.
//
// Hoogvliet joined this list in Dec 2026: hoogvliet.nl now puts a JavaScript
// "Client Challenge" (bot protection) in front of /aanbiedingen, which a plain
// HTTP scraper can't pass. From CI it gets the challenge on nearly every run,
// which turned the whole nightly red from 5 Dec on. Its live offers stay until
// they pass their validity date; refresh with `db:scrape hoogvliet` when it lets
// requests through.
const BEST_EFFORT = new Set<string>(["gall", "hoogvliet"]);

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const dumpAt = args.indexOf("--dump");
  const dumpPath = dumpAt >= 0 ? args[dumpAt + 1] : undefined;
  if (dumpAt >= 0 && (!dry || !dumpPath)) throw new Error("--dump <file> needs --dry");
  const dumped: object[] = [];
  const slugs = args.filter((a, i) => !a.startsWith("--") && i !== dumpAt + 1);

  const selected = slugs.length
    ? SCRAPERS.filter((s) => slugs.includes(s.slug))
    : SCRAPERS.filter((s) => !DISABLED_BY_DEFAULT.has(s.slug));

  if (!slugs.length && DISABLED_BY_DEFAULT.size) {
    console.log(`(skipping by default: ${[...DISABLED_BY_DEFAULT].join(", ")} — pass the slug explicitly to run)`);
  }

  if (selected.length === 0) {
    console.error(
      `No matching scrapers for [${slugs.join(", ")}]. Known: ${SCRAPERS.map((s) => s.slug).join(", ")}`,
    );
    process.exit(1);
  }

  // Store labels missing from the taxonomy map (taxonomy.ts), per store, with the
  // number of offers under each: reported so the map gets extended.
  const unmapped: { store: string; label: string; count: number }[] = [];

  // Collected for the end-of-run health summary and the process exit code.
  const threw: string[] = [];
  const staleStores: string[] = [];
  const degraded: string[] = []; // best-effort stores that failed (non-fatal)

  for (const scraper of selected) {
    const started = Date.now();
    console.log(`\n▶ Scraping ${scraper.name} (${scraper.slug})…`);
    try {
      const offers = await scraper.scrape();
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`  Found ${offers.length} offers in ${secs}s.`);

      if (MAPPED_STORES.includes(scraper.slug)) {
        const counts = new Map<string, number>();
        for (const o of offers) {
          const v = labelVerdict(scraper.slug, o.storeCategory);
          if (v.kind === "unknown") counts.set(v.label, (counts.get(v.label) ?? 0) + 1);
        }
        for (const [label, count] of [...counts].sort((a, b) => b[1] - a[1])) {
          unmapped.push({ store: scraper.slug, label, count });
          console.log(`  ⚠ Store label not mapped: "${label}" (${count} offers) — add it to taxonomy.ts`);
        }
      }

      // Freshness gate: a below-floor result is a failed scrape, not an empty
      // ad. Skip persisting it (never let it wipe the store's live offers) and
      // mark the run for a non-zero exit so the nightly job alerts.
      const floor = minOffersFor(scraper.slug);
      if (offers.length < floor) {
        console.error(
          `  ✖ FRESHNESS: ${scraper.name} returned ${offers.length} offers (floor ${floor}). ` +
            `Skipping persist so live offers are left intact.`,
        );
        if (BEST_EFFORT.has(scraper.slug)) {
          degraded.push(`${scraper.slug} (${offers.length})`);
        } else {
          staleStores.push(`${scraper.slug} (${offers.length})`);
          process.exitCode = 1;
        }
        continue;
      }

      if (dry) {
        dumped.push(
          ...offers.map((o) => ({
            store: scraper.slug, name: o.name, brand: o.brand, storeCategory: o.storeCategory,
            description: o.description, category: o.category, categorySource: o.categorySource ?? null,
          })),
        );
        // Categorisation evidence coverage (CATEGORIZATION_REDESIGN.md §4.1).
        const labels = new Set(offers.map((o) => o.storeCategory).filter(Boolean));
        console.log(
          `  Evidence: store category on ${offers.filter((o) => o.storeCategory).length}/${offers.length} ` +
            `(${labels.size} distinct), description on ${offers.filter((o) => o.description).length}/${offers.length}.`,
        );
        const byCategory = offers.reduce<Record<string, number>>((acc, o) => {
          acc[o.category] = (acc[o.category] ?? 0) + 1;
          return acc;
        }, {});
        console.table(byCategory);
        console.log(
          offers.slice(0, 8).map((o) => ({
            name: o.name.slice(0, 40),
            cat: o.category,
            sale: o.salePrice,
            was: o.originalPrice,
            "-%": o.discountPercent,
          })),
        );
        continue;
      }

      const result = await persistOffers(scraper, offers);
      console.log(
        `  Saved: ${result.created} new, ${result.updated} updated, ${result.expired} past-date removed (${result.products} new products, ${result.resized} kept their product after a pack-size change).`,
      );
      console.log(
        `  Categories: ${result.byClassifier} from the cached classifier, ${result.conflicts} conflicts for review, ` +
          `${result.stale} cached results to classify again.`,
      );
    } catch (err) {
      console.error(`  ✖ ${scraper.name} failed:`, err);
      if (BEST_EFFORT.has(scraper.slug)) {
        degraded.push(scraper.slug);
      } else {
        threw.push(scraper.slug);
        process.exitCode = 1;
      }
    }
  }

  if (dumpPath) {
    writeFileSync(dumpPath, JSON.stringify(dumped, null, 1));
    console.log(`\nWrote ${dumped.length} offers to ${dumpPath}.`);
  }
  reportUnmapped(unmapped);

  // End-of-run health summary. This is what a human (or the Actions failure
  // email) scans first: green = every selected store returned a healthy ad.
  const problems = [
    ...(threw.length ? [`errored: ${threw.join(", ")}`] : []),
    ...(staleStores.length ? [`below freshness floor: ${staleStores.join(", ")}`] : []),
  ];
  const degradedNote = degraded.length
    ? ` Best-effort store(s) degraded (kept last data, run not failed): ${degraded.join(", ")}.`
    : "";
  if (problems.length) {
    console.error(`\n✖ Scrape finished with problems — ${problems.join("; ")}.${degradedNote}`);
  } else if (degraded.length) {
    console.log(
      `\n✔ ${selected.length - degraded.length}/${selected.length} store(s) healthy.${degradedNote}`,
    );
  } else {
    console.log(`\n✔ All ${selected.length} store(s) healthy.`);
  }
}

/**
 * List unmapped store labels in the log and, on GitHub Actions, in the job summary.
 * Not a failure: those offers fall back to keywords until the label is mapped.
 */
function reportUnmapped(unmapped: { store: string; label: string; count: number }[]) {
  if (!unmapped.length) {
    console.log("\nEvery store label is in the taxonomy map.");
    return;
  }
  console.log(`\n⚠ ${unmapped.length} store label(s) not in the taxonomy map (src/scrapers/taxonomy.ts):`);
  for (const u of unmapped) console.log(`  ${u.store}: "${u.label}" (${u.count} offers)`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const rows = unmapped.map((u) => `| ${u.store} | ${u.label.replace(/\|/g, "\\|")} | ${u.count} |`);
    appendFileSync(
      summary,
      ["### Store labels not in the taxonomy map", "", "| Store | Label | Offers |", "|---|---|---|", ...rows, ""].join("\n"),
    );
  }
}

main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
