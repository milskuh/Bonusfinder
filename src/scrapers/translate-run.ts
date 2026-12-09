// src/scrapers/translate-run.ts
// CLI: fill in English product names (Product.nameEn) with Claude.
//
//   npm run db:translate
//       Translates products WITH A CURRENT OFFER that have no English name yet,
//       via the API (needs ANTHROPIC_API_KEY). Run daily after the scrape.
//       Products without a current offer aren't on the site; they're translated
//       when they reappear in an offer.
//   npm run db:translate -- --export <dir> [--size 400]
//       READ-ONLY. Writes the same products to <dir>/batches/batch-NNN.jsonl
//       ({id, name} per line), for translation in Claude Code on the Max plan.
//   npm run db:translate -- --import <dir> [--dry]
//       Validates <dir>/results/batch-NNN.jsonl ({id, brand, nameEn} per line,
//       see translate-instructions.md) and writes Product.nameBrand + nameEn.
//       Run with --dry first; the real import needs the owner's OK. No API key.
//
// Idempotent: only untranslated products are sent or written.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { db } from "../lib/db";
import { checkTranslation, hasApiKey, translateToEnglish, type EnglishName } from "./translate";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Products on the site (a current offer) without an English name. */
function pending() {
  return db.product.findMany({
    where: { nameEn: null, offers: { some: { validUntil: { gte: new Date() } } } },
    orderBy: { id: "asc" },
    select: { id: true, name: true },
  });
}

const readJsonl = (file: string): unknown[] =>
  readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim()).map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  });

async function exportBatches(dir: string) {
  const rows = await pending();
  const size = Number(arg("size") ?? 400);
  mkdirSync(path.join(dir, "batches"), { recursive: true });
  mkdirSync(path.join(dir, "results"), { recursive: true });
  let n = 0;
  for (let i = 0; i < rows.length; i += size) {
    n++;
    const file = path.join(dir, "batches", `batch-${String(n).padStart(3, "0")}.jsonl`);
    writeFileSync(file, rows.slice(i, i + size).map((r) => JSON.stringify(r)).join("\n") + "\n");
  }
  console.log(`Exported ${rows.length} untranslated current products to ${n} batches in ${path.join(dir, "batches")}.`);
}

async function importResults(dir: string, dry: boolean) {
  const names = new Map<string, string>();
  for (const f of readdirSync(path.join(dir, "batches")).filter((f) => f.endsWith(".jsonl")).sort()) {
    for (const r of readJsonl(path.join(dir, "batches", f)) as { id: string; name: string }[]) names.set(r.id, r.name);
  }
  const results = new Map<string, EnglishName>();
  const errors: string[] = [];
  let unknown = 0;
  let duplicate = 0;
  for (const f of readdirSync(path.join(dir, "results")).filter((f) => f.endsWith(".jsonl")).sort()) {
    for (const r of readJsonl(path.join(dir, "results", f))) {
      const id = (r as { id?: unknown } | null)?.id;
      if (typeof id !== "string" || !names.has(id)) unknown++;
      else if (results.has(id)) duplicate++;
      else {
        const c = checkTranslation(names.get(id)!, r);
        if (c.ok) results.set(id, c.value);
        else errors.push(`${names.get(id)}: ${c.error}`);
      }
    }
  }
  const missing = [...names.keys()].filter((id) => !results.has(id));

  // Only products that still have no English name are written.
  const open = new Set(
    (await db.product.findMany({ where: { id: { in: [...results.keys()] }, nameEn: null }, select: { id: true } })).map((p) => p.id),
  );
  const writes = [...results].filter(([id]) => open.has(id));
  console.log(
    `${dry ? "[dry] Would write" : "Writing"} ${writes.length} English names ` +
      `(${results.size} valid results; ${missing.length} missing, ${errors.length} invalid, ${unknown} unknown ids, ` +
      `${duplicate} duplicates; ${results.size - writes.length} already translated). ` +
      `With a brand part: ${writes.filter(([, t]) => t.brand).length}.`,
  );
  for (const e of errors.slice(0, 20)) console.log(`  invalid: ${e}`);
  if (dry) {
    const step = Math.max(1, Math.floor(writes.length / 25));
    console.log("Sample:");
    console.table(
      writes.filter((_, i) => i % step === 0).slice(0, 25)
        .map(([id, t]) => ({ dutch: names.get(id)!.slice(0, 40), brand: t.brand ?? "", product: t.nameEn.slice(0, 40) })),
    );
    return;
  }

  // Sequential, one row at a time: no parallel bursts at production.
  for (const [id, t] of writes) await db.product.update({ where: { id }, data: { nameBrand: t.brand, nameEn: t.nameEn } });
  console.log(`Done: wrote ${writes.length} English names.`);
}

async function translateWithApi() {
  if (!hasApiKey()) {
    console.error(
      "ANTHROPIC_API_KEY is not set. Add it to .env (see .env.example), then re-run `npm run db:translate`.",
    );
    process.exitCode = 1;
    return;
  }

  const rows = await pending();
  if (rows.length === 0) {
    console.log("All current product names are already translated. Nothing to do.");
    return;
  }

  console.log(`Translating ${rows.length} product names to English…`);
  const translations = await translateToEnglish(
    rows.map((p) => p.name),
    (done, total) => console.log(`  ${done}/${total}…`),
  );

  // An invalid translation stays untranslated and is retried on the next run.
  const ok = rows.flatMap((p, i) => (translations[i] ? [{ id: p.id, t: translations[i]! }] : []));
  await db.$transaction(
    ok.map(({ id, t }) => db.product.update({ where: { id }, data: { nameBrand: t.brand, nameEn: t.nameEn } })),
  );
  if (ok.length < rows.length) console.warn(`${rows.length - ok.length} translations were invalid; retried next run.`);
  console.log(`Done: translated ${ok.length} product names.`);
}

async function main() {
  const exportDir = arg("export");
  const importDir = arg("import");
  if (exportDir) await exportBatches(exportDir);
  else if (importDir) {
    if (!existsSync(path.join(importDir, "results"))) throw new Error(`No results folder in ${importDir}`);
    await importResults(importDir, process.argv.includes("--dry"));
  } else await translateWithApi();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
