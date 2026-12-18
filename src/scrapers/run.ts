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
import type { IngestionStatus } from "@prisma/client";
import { db } from "../lib/db";
import { persistOffers } from "./persist";
import { BASELINE_RUNS, countRunning, dropVerdict } from "./ingestion-health";
import { labelVerdict, MAPPED_STORES } from "./taxonomy";
import { SizeMemo } from "./size-memo";
import type { ScrapedOffer, Scraper } from "./types";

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

// Stores whose scraper asks one request per deal for its pack size, and so
// remembers the answers (size-memo.ts, PackSizeMemo).
const SIZE_MEMO_STORES = new Set<string>(["ah"]);

/**
 * The store's remembered pack sizes. The memo only saves requests: when it
 * can't be read (the migration not yet applied), the scraper asks every deal.
 */
async function loadSizeMemo(store: string): Promise<SizeMemo | undefined> {
  if (!SIZE_MEMO_STORES.has(store)) return undefined;
  try {
    const rows = await db.packSizeMemo.findMany({ where: { store } });
    return new SizeMemo(
      store,
      rows.map((r) => ({
        key: r.key,
        contentAmount: r.contentAmount == null ? null : Number(r.contentAmount),
        contentUnit: r.contentUnit,
        checkedAt: r.checkedAt,
      })),
    );
  } catch (err) {
    console.error(`  ⚠ Pack-size memo not readable, asking every deal: ${firstLine(err)}`);
    return new SizeMemo(store);
  }
}

/** An error in one line: Prisma's code and its last line, which says what went wrong. */
function firstLine(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: unknown })?.code;
  const last = text.split("\n").map((l) => l.trim()).filter(Boolean).pop()?.slice(0, 200) ?? "";
  return typeof code === "string" ? `${code}: ${last}` : last;
}

/** Save what this scrape learned. Never on a dry run; a failure only costs requests next time. */
async function saveSizeMemo(memo: SizeMemo | undefined, dry: boolean): Promise<void> {
  const changes = memo?.changes() ?? [];
  if (!memo || changes.length === 0) return;
  if (dry) {
    console.log(`  Pack-size memo: ${changes.length} answers not saved (dry run).`);
    return;
  }
  try {
    await db.$transaction(
      changes.map((c) =>
        db.packSizeMemo.upsert({
          where: { store_key: { store: memo.store, key: c.key } },
          create: { store: memo.store, ...c },
          update: { contentAmount: c.contentAmount, contentUnit: c.contentUnit, checkedAt: c.checkedAt },
        }),
      ),
    );
    console.log(`  Pack-size memo: ${changes.length} answers saved.`);
  } catch (err) {
    console.error(`  ⚠ Pack-size memo not saved: ${firstLine(err)}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const dumpAt = args.indexOf("--dump");
  const dumpPath = dumpAt >= 0 ? args[dumpAt + 1] : undefined;
  if (dumpAt >= 0 && (!dry || !dumpPath)) throw new Error("--dump <file> needs --dry");
  const dumped: object[] = [];
  // Every bare argument is a store slug, except the file name after --dump.
  // (Without --dump, dumpAt + 1 is 0: the first slug used to be dropped, and
  // `db:scrape -- gall` scraped every store.)
  const slugs = args.filter((a, i) => !a.startsWith("--") && !(dumpAt >= 0 && i === dumpAt + 1));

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
  const droppedStores: string[] = [];
  const degraded: string[] = []; // best-effort stores that failed (non-fatal)
  const health: RunRecord[] = [];

  for (const scraper of selected) {
    const started = Date.now();
    const startedAt = new Date(started);
    // What this store's run is written as (IngestionRun), filled in as it goes.
    const run: RunRecord = { store: scraper.slug, startedAt, status: "error", offers: null, running: null };
    console.log(`\n▶ Scraping ${scraper.name} (${scraper.slug})…`);
    try {
      const sizeMemo = await loadSizeMemo(scraper.slug);
      const offers = await scraper.scrape({ sizeMemo });
      await saveSizeMemo(sizeMemo, dry);
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      const running = countRunning(offers, startedAt);
      run.offers = offers.length;
      run.running = running;
      console.log(`  Found ${offers.length} offers in ${secs}s (${running} running now).`);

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
        run.status = "below_floor";
        continue;
      }

      if (dry) {
        dumped.push(
          ...offers.map((o) => ({
            store: scraper.slug, name: o.name, brand: o.brand, storeCategory: o.storeCategory,
            description: o.description, category: o.category, categorySource: o.categorySource ?? null,
            contentAmount: o.contentAmount, contentUnit: o.contentUnit, validFrom: o.validFrom, validUntil: o.validUntil,
          })),
        );
        // Categorisation evidence coverage (CATEGORIZATION_REDESIGN.md §4.1).
        const labels = new Set(offers.map((o) => o.storeCategory).filter(Boolean));
        console.log(
          `  Evidence: store category on ${offers.filter((o) => o.storeCategory).length}/${offers.length} ` +
            `(${labels.size} distinct), description on ${offers.filter((o) => o.description).length}/${offers.length}.`,
        );
        const count = (has: (o: ScrapedOffer) => boolean) => `${offers.filter(has).length}/${offers.length}`;
        console.log(
          `  Prices: sale price on ${count((o) => o.salePrice != null)}, regular price on ` +
            `${count((o) => o.originalPrice != null)}, discount % on ${count((o) => o.discountPercent != null)}.`,
        );
        const runningNow = (o: ScrapedOffer) => o.validFrom <= startedAt && o.validUntil >= startedAt;
        console.log(
          `  Pack size on ${count((o) => o.contentAmount != null)} ` +
            `(running now: ${offers.filter((o) => runningNow(o) && o.contentAmount != null).length}/${offers.filter(runningNow).length}).`,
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

      // Relative check (ingestion-health.ts): far fewer running offers than this
      // store's recent runs is a partial collapse the floor above can't see. The
      // offers are still saved, because a save never removes a running offer; the
      // run is marked so the nightly job alerts.
      const verdict = dropVerdict(running, await earlierRunning(scraper.slug));
      run.median = verdict.median;
      if (verdict.dropped) {
        const what = `${scraper.slug} (${running} running, recent median ${Math.round(verdict.median!)})`;
        console.error(
          `  ✖ DROP: ${scraper.name} has ${running} offers running now, under half its recent median ` +
            `of ${Math.round(verdict.median!)}. Saving anyway: a save never removes running offers.`,
        );
        if (BEST_EFFORT.has(scraper.slug)) {
          degraded.push(what);
        } else {
          droppedStores.push(what);
          process.exitCode = 1;
        }
      }

      const result = await persistOffers(scraper, offers);
      run.status = verdict.dropped ? "dropped" : "ok";
      run.created = result.created;
      run.updated = result.updated;
      console.log(
        `  Saved: ${result.created} new, ${result.updated} updated, ${result.unchanged} unchanged, ${result.expired} past-date removed (${result.archived} archived) (${result.products} new products, ${result.resized} kept their product after a pack-size change, ${result.moved} offers moved to another product).`,
      );
      console.log(
        `  Categories: ${result.byClassifier} from the cached classifier, ${result.conflicts} conflicts for review, ` +
          `${result.stale} cached results to classify again.`,
      );
      console.log(
        `  Photos: ${result.deadImages} dead links from the store, ${result.imageFallbacks} offers on a fallback photo.`,
      );
    } catch (err) {
      console.error(`  ✖ ${scraper.name} failed:`, err);
      run.error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      if (BEST_EFFORT.has(scraper.slug)) {
        degraded.push(scraper.slug);
      } else {
        threw.push(scraper.slug);
        process.exitCode = 1;
      }
    } finally {
      run.durationMs = Date.now() - started;
      health.push(run);
      if (!dry) await recordRun(run);
    }
  }

  if (dumpPath) {
    writeFileSync(dumpPath, JSON.stringify(dumped, null, 1));
    console.log(`\nWrote ${dumped.length} offers to ${dumpPath}.`);
  }
  reportUnmapped(unmapped);
  if (!dry) reportHealth(health);

  // End-of-run health summary. This is what a human (or the Actions failure
  // email) scans first: green = every selected store returned a healthy ad.
  const problems = [
    ...(threw.length ? [`errored: ${threw.join(", ")}`] : []),
    ...(staleStores.length ? [`below freshness floor: ${staleStores.join(", ")}`] : []),
    ...(droppedStores.length ? [`far below recent runs: ${droppedStores.join(", ")}`] : []),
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

/** One store's run as it is written to IngestionRun and shown in the job summary. */
interface RunRecord {
  store: string;
  startedAt: Date;
  durationMs?: number;
  status: IngestionStatus;
  offers: number | null;
  running: number | null;
  /** The recent median the run was compared with (summary only, not stored). */
  median?: number | null;
  created?: number;
  updated?: number;
  error?: string;
}

// IngestionRun is monitoring: when it can't be read or written (most likely the
// migration hasn't been applied yet) the scrape goes on without it. Warned once.
let monitoringOn = true;
function monitoringOff(err: unknown) {
  if (!monitoringOn) return;
  monitoringOn = false;
  const msg = err instanceof Error ? err.message.split("\n").filter(Boolean).pop() : String(err);
  console.warn(`  ⚠ IngestionRun unavailable, skipping the relative check this run: ${msg}`);
}

/** The store's recent saved runs' running counts, newest first ([] when unavailable). */
async function earlierRunning(store: string): Promise<number[]> {
  if (!monitoringOn) return [];
  try {
    const runs = await db.ingestionRun.findMany({
      where: { store, status: { in: ["ok", "dropped"] }, running: { not: null } },
      orderBy: { startedAt: "desc" },
      take: BASELINE_RUNS,
      select: { running: true },
    });
    return runs.map((r) => r.running!);
  } catch (err) {
    monitoringOff(err);
    return [];
  }
}

async function recordRun(run: RunRecord) {
  if (!monitoringOn) return;
  try {
    await db.ingestionRun.create({
      data: {
        store: run.store,
        startedAt: run.startedAt,
        durationMs: run.durationMs ?? 0,
        status: run.status,
        offers: run.offers,
        running: run.running,
        created: run.created ?? null,
        updated: run.updated ?? null,
        error: run.error ?? null,
      },
    });
  } catch (err) {
    monitoringOff(err);
  }
}

/** Per-store table in the GitHub Actions job summary (no-op outside Actions). */
function reportHealth(runs: RunRecord[]) {
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (!summary || !runs.length) return;
  const cell = (n: number | null | undefined) => (n == null ? "–" : String(Math.round(n)));
  const rows = runs.map(
    (r) => `| ${r.store} | ${r.status} | ${cell(r.offers)} | ${cell(r.running)} | ${cell(r.median)} | ${cell((r.durationMs ?? 0) / 1000)} s |`,
  );
  appendFileSync(
    summary,
    ["### Stores", "", "| Store | Status | Offers | Running now | Recent median | Time |", "|---|---|---|---|---|---|", ...rows, ""].join("\n"),
  );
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
