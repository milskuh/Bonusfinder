#!/usr/bin/env node
// scripts/seo/check-indexability.mjs
//
// Checks what a crawler sees on checkdebonus.nl (or a local production build):
// status, redirects, robots (meta and header), canonical, Vercel cache, the
// server-rendered offer cards and words in <main> (<article> or <body> on a
// page without one), sitemap membership and the internal links of every page. Fails (exit 1) on the problems that make
// Search Console report pages as not indexed. Node 18+, no dependencies.
//
//   npm run seo:check                                # production
//   npm run seo:check -- http://localhost:3000       # next build && next start
//   npm run seo:check -- http://localhost:3000 --concurrency=2 --out=path.csv
//
// Flags:
//   --site=<origin>      the canonical origin the pages and sitemap use
//                        (default https://checkdebonus.nl, also for local runs)
//   --concurrency=<n>    parallel requests, 1 to 4 (default 4)
//   --strict-links=false links from sitemap pages to noindex pages warn
//                        instead of fail (they fail by default since I6)
//   --out=<file>         CSV path (default docs/seo/gsc/indexability-<date>.csv,
//                        with the host added for anything but production)
//   --only=<sources>     check only these URLs: sitemap, combo, extra, param,
//                        linked (comma-separated), e.g. --only=combo
//   --accept=<value>     the Accept header (default: a crawler's for production,
//                        */* elsewhere; see ACCEPT below)
//
// The store and category slugs come from STORE_PAGES and CATEGORY_PAGES in
// src/lib/seo.ts, read as text, so the script needs neither a build nor tsx.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const USER_AGENT = "checkdebonus-seo-check";
const TIMEOUT_MS = 30_000;
const MAX_HOPS = 6;

// A page with fewer cards than this and fewer words than WORDS_MIN is thin.
const CARDS_MIN = 3;
const WORDS_MIN = 150;

// Account pages are noindex by design and linked from the site header on every
// page. A link to them is not the crawl waste the noindex-link check is about
// (store/category hubs linking to thin combinations), so it's left out of it.
const ACCOUNT_PATHS = ["/sign-in", "/sign-up", "/favorites", "/basket"];
const EXTRA_PATHS = [...ACCOUNT_PATHS, "/mcp", "/llms.txt", "/en"];
const PARAM_PATHS = ["/albert-heijn?q=koffie", "/albert-heijn?sort=discount", "/albert-heijn?timeframe=upcoming"];

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const flags = Object.fromEntries(
  argv
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [k, ...v] = a.slice(2).split("=");
      return [k, v.length ? v.join("=") : "true"];
    }),
);
const trimSlash = (s) => s.replace(/\/+$/, "");
const BASE = trimSlash(argv.find((a) => !a.startsWith("--")) ?? "https://checkdebonus.nl");
const SITE = trimSlash(flags.site ?? "https://checkdebonus.nl");
const CONCURRENCY = Math.min(4, Math.max(1, Number(flags.concurrency ?? 4) || 4));
const STRICT_LINKS = flags["strict-links"] !== "false";
// Only the URLs from these sources: sitemap, combo, extra, param, linked.
const ONLY = flags.only ? flags.only.split(",") : null;
const IS_PRODUCTION = new URL(BASE).origin === new URL(SITE).origin;
// Production gets a crawler's Accept header. A local build runs with Clerk test
// keys, and Clerk redirects (307) every text/html request without its dev-browser
// cookie to *.clerk.accounts.dev, so locally the pages are asked for as */*.
const ACCEPT = flags.accept ?? (IS_PRODUCTION ? "text/html,application/xhtml+xml,*/*;q=0.8" : "*/*");

// ---------------------------------------------------------------------------
// Store and category slugs from the code
// ---------------------------------------------------------------------------

async function routeConstants() {
  const file = path.join(ROOT, "src/lib/seo.ts");
  const src = await readFile(file, "utf8");
  const slugsOf = (name) => {
    const start = src.indexOf(`export const ${name}`);
    if (start < 0) throw new Error(`${name} not found in ${file}`);
    const open = src.indexOf("[", src.indexOf("=", start));
    const close = src.indexOf("\n];", open);
    const slugs = [...src.slice(open, close).matchAll(/urlSlug:\s*"([^"]+)"/g)].map((m) => m[1]);
    if (slugs.length === 0) throw new Error(`no urlSlug entries in ${name} (${file})`);
    return slugs;
  };
  return { stores: slugsOf("STORE_PAGES"), categories: slugsOf("CATEGORY_PAGES") };
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

/** Path plus query of a URL on the site or the base ("/" for the root), or null for other hosts. */
function sitePath(href, from = SITE) {
  let u;
  try {
    u = new URL(href, from);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.origin !== new URL(SITE).origin && u.origin !== new URL(BASE).origin) return null;
  return `${u.pathname || "/"}${u.search}`;
}

// ---------------------------------------------------------------------------
// HTML (regex parsing; the pages are server-rendered by Next.js)
// ---------------------------------------------------------------------------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** Script, style and template contents removed: the RSC payload and JSON-LD aren't markup. */
const stripCode = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ");

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? "");
  }
  return out;
}

const tagsOf = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => ({ raw: m[0], ...attrs(m[0]) }));

/** The page's content: <main>, else the first <article> (/privacy has no <main>), else <body>. */
function contentOf(html) {
  for (const root of ["main", "article", "body"]) {
    const start = html.search(new RegExp(`<${root}\\b`, "i"));
    const end = html.toLowerCase().lastIndexOf(`</${root}>`);
    if (start >= 0 && end > start) return { root, html: html.slice(start, end) };
  }
  return { root: "", html: "" };
}

function parsePage(html) {
  const markup = stripCode(html);
  const metaRobots = tagsOf(markup, "meta")
    .filter((m) => ["robots", "googlebot"].includes((m.name ?? "").toLowerCase()))
    .map((m) => m.content ?? "")
    .join(", ");
  const canonical = tagsOf(markup, "link").find((l) => (l.rel ?? "").toLowerCase().split(/\s+/).includes("canonical"))?.href ?? "";
  const { root, html: main } = contentOf(markup);
  // The offer card's product heading (src/components/offers/offer-card.tsx).
  const cards = tagsOf(main, "h3").filter((h) => /\bline-clamp-2\b/.test(h.class ?? "") && /\btext-card-foreground\b/.test(h.class ?? "")).length;
  const words = decode(main.replace(/<[^>]+>/g, " "))
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const links = [
    ...new Set(
      tagsOf(markup, "a")
        .map((a) => a.href)
        .filter((h) => h && !h.startsWith("#") && !/^(mailto|tel|javascript):/i.test(h))
        .map((h) => sitePath(h.split("#")[0]))
        .filter(Boolean),
    ),
  ];
  return { metaRobots, canonical, cards, words, links, root };
}

// ---------------------------------------------------------------------------
// robots.txt (Google's rules: the longest matching path wins, Allow on a tie)
// ---------------------------------------------------------------------------

function parseRobots(txt) {
  const groups = [];
  let group = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (key === "user-agent") {
      if (!group || !lastWasAgent) groups.push((group = { agents: [], rules: [] }));
      group.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (group && (key === "allow" || key === "disallow")) group.rules.push({ allow: key === "allow", path: value });
  }
  const forAgent = (a) => groups.filter((g) => g.agents.includes(a)).flatMap((g) => g.rules);
  const google = forAgent("googlebot");
  return google.length ? google : forAgent("*");
}

function robotsMatch(pattern, pathq) {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = body
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${re}${anchored ? "$" : ""}`).test(pathq);
}

/** The deciding rule for a path, or null when nothing matches (allowed). */
function robotsRule(rules, pathq) {
  let best = null;
  for (const r of rules) {
    if (r.path === "" || !robotsMatch(r.path, pathq)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow && !best.allow)) best = r;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

async function request(url) {
  const res = await fetch(url, {
    redirect: "manual",
    headers: { "user-agent": USER_AGENT, accept: ACCEPT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const type = res.headers.get("content-type") ?? "";
  const body = /html|xml|text/.test(type) ? await res.text() : (await res.arrayBuffer(), "");
  return { status: res.status, headers: res.headers, body, type };
}

/** GET with redirects followed by hand, so every hop and its Location is recorded. */
async function fetchPage(pathq) {
  const hops = [];
  let url = BASE + pathq;
  for (let i = 0; i < MAX_HOPS; i++) {
    let res;
    try {
      res = await request(url);
    } catch (e) {
      return { error: e.cause?.code ?? e.name ?? String(e), hops };
    }
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      hops.push(`${res.status} ${location}`);
      const next = new URL(location, url);
      // A redirect to the canonical host is followed on the base when testing locally.
      if (next.origin === new URL(SITE).origin) url = BASE + next.pathname + next.search;
      else if (next.origin === new URL(BASE).origin) url = next.href;
      else return { ...res, hops, offsite: next.href };
      continue;
    }
    return { ...res, hops, finalPath: sitePath(url, BASE) };
  }
  return { error: "too many redirects", hops };
}

async function pool(items, n, fn) {
  let next = 0;
  let done = 0;
  const tick = () => {
    done++;
    if (process.stderr.isTTY) process.stderr.write(`\r  ${done}/${items.length}`);
    else if (done % 50 === 0 || done === items.length) process.stderr.write(`  ${done}/${items.length}\n`);
  };
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await fn(item);
        tick();
      }
    }),
  );
  if (process.stderr.isTTY) process.stderr.write("\n");
}

// ---------------------------------------------------------------------------
// Checking one URL
// ---------------------------------------------------------------------------

/** One row per URL: what the crawler sees. `sources`: why it is checked. */
const rows = new Map();

function rowFor(pathq) {
  if (!rows.has(pathq)) rows.set(pathq, { path: pathq, sources: new Set(), inSitemap: false });
  return rows.get(pathq);
}

async function check(row, rules) {
  let res = await fetchPage(row.path);
  row.retryStatus = "";
  // A 5xx is requested once more, to tell a one-off from a page that always fails.
  if (!res.error && res.status >= 500) {
    await new Promise((r) => setTimeout(r, 1500));
    const again = await fetchPage(row.path);
    row.retryStatus = again.error ? again.error : String(again.status);
    row.retryCache = again.error ? "" : again.headers.get("x-vercel-cache") ?? "";
  }
  row.status = res.error ? `ERR ${res.error}` : res.hops.length ? Number(res.hops[0].split(" ")[0]) : res.status;
  row.finalStatus = res.error ? 0 : res.offsite ? "offsite" : res.status;
  row.redirects = res.hops.join(" > ");
  row.finalPath = res.finalPath ?? "";
  row.offsite = res.offsite ?? "";
  row.contentType = res.type ?? "";
  // Vercel's cache header; `next start` sends its own (x-nextjs-cache).
  row.cache = res.headers?.get("x-vercel-cache") ?? res.headers?.get("x-nextjs-cache") ?? "";
  row.xRobots = res.headers?.get("x-robots-tag") ?? "";
  const page = res.body && /html/.test(res.type) ? parsePage(res.body) : null;
  row.metaRobots = page?.metaRobots ?? "";
  row.canonical = page?.canonical ?? "";
  row.cards = page?.cards ?? "";
  row.words = page?.words ?? "";
  row.root = page?.root ?? "";
  row.links = page?.links ?? [];
  row.noindex = /\b(noindex|none)\b/i.test(`${row.metaRobots}, ${row.xRobots}`);
  const rule = robotsRule(rules, row.path);
  row.robotsBlocked = !!rule && !rule.allow;
  row.robotsRule = rule ? `${rule.allow ? "Allow" : "Disallow"}: ${rule.path}` : "";
  row.canonicalPath = row.canonical ? sitePath(row.canonical) ?? row.canonical : "";
  row.canonicalSelf = !!row.canonical && new URL(row.canonical, SITE).origin === new URL(SITE).origin && row.canonicalPath === row.path;
}

// ---------------------------------------------------------------------------
// Sitemap
// ---------------------------------------------------------------------------

async function sitemapUrls(pathq = "/sitemap.xml", seen = new Set()) {
  if (seen.has(pathq)) return [];
  seen.add(pathq);
  const res = await request(BASE + pathq);
  if (res.status !== 200) throw new Error(`${pathq} returned ${res.status}`);
  const locs = [...res.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decode(m[1]));
  if (/<sitemapindex\b/.test(res.body)) {
    const nested = await Promise.all(locs.map((l) => sitemapUrls(sitePath(l) ?? l, seen)));
    return nested.flat();
  }
  return locs;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

function pageType(p, stores, categories) {
  const [pathname, query] = p.split("?");
  const parts = pathname.split("/").filter(Boolean);
  if (query && /(^|&)pagina=/.test(query)) {
    if (parts.length === 2) return "pagination (store × category)";
    return stores.includes(parts[0]) ? "pagination (store)" : "pagination (category)";
  }
  if (parts.length === 0) return "homepage";
  if (parts.length === 1 && parts[0] === "volgende-week") return "volgende week";
  if (parts.length === 1) {
    if (stores.includes(parts[0])) return "store";
    if (categories.includes(parts[0])) return "category";
    return "other page";
  }
  if (parts.length === 2 && parts[1] === "volgende-week") return "volgende week";
  if (parts.length === 2 && stores.includes(parts[0]) && categories.includes(parts[1])) return "store × category";
  return "other page";
}

const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function table(header, body) {
  const widths = header.map((h, i) => Math.max(String(h).length, ...body.map((r) => String(r[i]).length)));
  const line = (r) => r.map((c, i) => (i === 0 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join("  ");
  return [line(header), widths.map((w) => "-".repeat(w)).join("  "), ...body.map(line)].join("\n");
}

async function main() {
  const startedAt = new Date();
  const { stores, categories } = await routeConstants();
  console.log(`Base ${BASE}  (canonical origin ${SITE}, ${CONCURRENCY} at a time, user agent ${USER_AGENT}, Accept ${ACCEPT})`);
  console.log(`From src/lib/seo.ts: ${stores.length} stores, ${categories.length} categories, ${stores.length * categories.length} store × category combinations`);

  const robotsRes = await request(`${BASE}/robots.txt`);
  const rules = robotsRes.status === 200 ? parseRobots(robotsRes.body) : [];
  console.log(`robots.txt: ${robotsRes.status}, ${rules.length} rules for Googlebot/*`);

  const sitemap = await sitemapUrls();
  const sitemapPaths = new Set();
  for (const loc of sitemap) {
    const p = sitePath(loc);
    if (!p) {
      console.log(`  sitemap URL on another host: ${loc}`);
      continue;
    }
    sitemapPaths.add(p);
    const r = rowFor(p);
    r.sources.add("sitemap");
    r.inSitemap = true;
    r.sitemapLoc = loc;
  }
  console.log(`sitemap.xml: ${sitemap.length} URLs${sitemap.length !== sitemapPaths.size ? ` (${sitemapPaths.size} unique)` : ""}`);

  for (const s of stores) for (const c of categories) rowFor(`/${s}/${c}`).sources.add("combo");
  for (const p of EXTRA_PATHS) rowFor(p).sources.add("extra");
  for (const p of PARAM_PATHS) rowFor(p).sources.add("param");

  if (ONLY) for (const [p, r] of rows) if (![...r.sources].some((s) => ONLY.includes(s))) rows.delete(p);
  console.log(`Checking ${rows.size} URLs${ONLY ? ` (only ${ONLY.join(", ")})` : ""}…`);
  await pool([...rows.values()], CONCURRENCY, (r) => check(r, rules));

  // Pages linked from sitemap pages that aren't checked yet.
  const linked = new Set();
  if (!ONLY || ONLY.includes("linked"))
    for (const r of rows.values()) if (r.inSitemap) for (const l of r.links) if (!rows.has(l)) linked.add(l);
  if (linked.size) {
    console.log(`Checking ${linked.size} more URLs linked from sitemap pages…`);
    for (const l of linked) rowFor(l).sources.add("linked");
    await pool([...linked].map((l) => rows.get(l)), CONCURRENCY, (r) => check(r, rules));
  }

  // -------------------------------------------------------------------------
  // Rules
  // -------------------------------------------------------------------------
  const fails = [];
  const warns = [];
  const fail = (rule, p, detail) => fails.push({ rule, path: p, detail });
  const warn = (rule, p, detail) => warns.push({ rule, path: p, detail });
  const isError = (r) => typeof r.status === "string" || r.status >= 500 || r.finalStatus >= 500;

  for (const r of rows.values()) {
    r.issues = [];
    if (isError(r)) {
      fail("5xx", r.path, `${r.status}${r.retryStatus ? `, again ${r.retryStatus}` : ""}${r.cache ? `, cache ${r.cache}` : ""}${r.retryCache ? `/${r.retryCache}` : ""}`);
      r.issues.push("5xx");
    }
    if (r.inSitemap) {
      if (r.status !== 200) {
        fail("sitemap-not-200", r.path, `${r.status}${r.redirects ? ` (${r.redirects})` : ""}`);
        r.issues.push("sitemap-not-200");
      }
      if (r.noindex) {
        fail("sitemap-noindex", r.path, r.metaRobots || r.xRobots);
        r.issues.push("sitemap-noindex");
      }
      if (r.status === 200 && !r.canonicalSelf) {
        fail("sitemap-canonical", r.path, r.canonical ? `canonical ${r.canonical}` : "no canonical");
        r.issues.push("sitemap-canonical");
      }
      if (r.status === 200 && Number(r.cards) < CARDS_MIN && Number(r.words) < WORDS_MIN) {
        warn("thin", r.path, `${r.cards} cards, ${r.words} words in <${r.root || "main"}>`);
        r.issues.push("thin");
      }
    }
    if (r.sources.has("combo") && r.status === 200 && !r.noindex && !r.inSitemap) {
      fail("combo-indexable-not-in-sitemap", r.path, `${r.cards} cards`);
      r.issues.push("combo-indexable-not-in-sitemap");
    }
    if (r.noindex && r.robotsBlocked) {
      fail("noindex-blocked-by-robots", r.path, `${r.robotsRule}; Google can't see the noindex`);
      r.issues.push("noindex-blocked-by-robots");
    }
  }

  // Links from sitemap pages.
  const brokenLinks = new Map();
  const noindexLinks = new Map();
  for (const r of rows.values()) {
    if (!r.inSitemap) continue;
    for (const l of r.links) {
      const t = rows.get(l);
      if (!t) continue;
      const final = t.finalStatus === "offsite" ? 0 : Number(t.finalStatus);
      if (typeof t.status === "string" || final >= 400) {
        if (!brokenLinks.has(l)) brokenLinks.set(l, { status: t.finalStatus || t.status, from: [] });
        brokenLinks.get(l).from.push(r.path);
      } else if (t.noindex && !ACCOUNT_PATHS.some((a) => l === a || l.startsWith(`${a}/`) || l.startsWith(`${a}?`))) {
        if (!noindexLinks.has(l)) noindexLinks.set(l, []);
        noindexLinks.get(l).push(r.path);
      }
    }
  }
  for (const [l, { status, from }] of brokenLinks) {
    fail("link-to-4xx-5xx", l, `${status}, linked from ${from.length} sitemap page(s): ${from.slice(0, 5).join(", ")}${from.length > 5 ? ", …" : ""}`);
    rows.get(l).issues.push("linked-from-sitemap-page-but-4xx/5xx");
  }
  for (const [l, from] of noindexLinks) {
    (STRICT_LINKS ? fail : warn)("link-to-noindex", l, `linked from ${from.length} sitemap page(s): ${from.slice(0, 6).join(", ")}${from.length > 6 ? ", …" : ""}`);
    rows.get(l).issues.push("noindex-but-linked-from-sitemap-pages");
  }

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  const all = [...rows.values()];
  console.log("");
  console.log("Sitemap URLs by page type");
  const types = new Map();
  for (const r of all.filter((x) => x.inSitemap)) {
    const t = pageType(r.path, stores, categories);
    const e = types.get(t) ?? { n: 0, ok: 0, noindex: 0, thin: 0 };
    e.n++;
    if (r.status === 200 && !r.noindex && r.canonicalSelf) e.ok++;
    if (r.noindex) e.noindex++;
    if (r.issues.includes("thin")) e.thin++;
    types.set(t, e);
  }
  const typeRows = [...types].sort((a, b) => b[1].n - a[1].n).map(([t, e]) => [t, e.n, e.ok, e.noindex, e.thin]);
  typeRows.push(["total", ...[1, 2, 3, 4].map((i) => typeRows.reduce((s, r) => s + r[i], 0))]);
  console.log(table(["type", "URLs", "200+self+index", "noindex", "thin"], typeRows));

  console.log("");
  console.log("Store × category combinations");
  const combos = all.filter((r) => r.sources.has("combo"));
  const comboCount = (f) => combos.filter(f).length;
  console.log(
    table(
      ["result", "URLs"],
      [
        ["200, indexable, in sitemap", comboCount((r) => r.status === 200 && !r.noindex && r.inSitemap)],
        ["200, indexable, not in sitemap", comboCount((r) => r.status === 200 && !r.noindex && !r.inSitemap)],
        ["200, noindex, not in sitemap", comboCount((r) => r.status === 200 && r.noindex && !r.inSitemap)],
        ["200, noindex, in sitemap", comboCount((r) => r.status === 200 && r.noindex && r.inSitemap)],
        ["404", comboCount((r) => r.status === 404)],
        ["5xx or error", comboCount(isError)],
        ["other", comboCount((r) => r.status !== 200 && r.status !== 404 && !isError(r))],
        ["total", combos.length],
      ],
    ),
  );

  console.log("");
  console.log("Other URLs");
  console.log(
    table(
      ["path", "status", "robots", "canonical", "robots.txt", "cards", "words"],
      all
        .filter((r) => r.sources.has("extra") || r.sources.has("param"))
        .map((r) => [
          r.path,
          `${r.status}${r.redirects ? ` → ${r.finalStatus}` : ""}`,
          (r.metaRobots || r.xRobots || "-").replace(/\s+/g, ""),
          r.canonicalPath || "-",
          r.robotsRule || "-",
          r.cards === "" ? "-" : r.cards,
          r.words === "" ? "-" : r.words,
        ]),
    ),
  );

  const statusCounts = new Map();
  for (const r of all) statusCounts.set(String(r.status), (statusCounts.get(String(r.status)) ?? 0) + 1);
  console.log("");
  console.log(`All ${all.length} URLs by first status: ${[...statusCounts].sort().map(([s, n]) => `${s}: ${n}`).join(", ")}`);
  const caches = new Map();
  for (const r of all) caches.set(r.cache || "-", (caches.get(r.cache || "-") ?? 0) + 1);
  console.log(`cache (x-vercel-cache, or x-nextjs-cache locally): ${[...caches].map(([s, n]) => `${s}: ${n}`).join(", ")}`);

  const group = (list) => {
    const by = new Map();
    for (const x of list) by.set(x.rule, [...(by.get(x.rule) ?? []), x]);
    return by;
  };
  console.log("");
  console.log(`FAIL: ${fails.length}`);
  for (const [rule, list] of group(fails)) {
    console.log(`  ${rule} (${list.length})`);
    for (const x of list.slice(0, 25)) console.log(`    ${x.path}  ${x.detail}`);
    if (list.length > 25) console.log(`    … ${list.length - 25} more in the CSV`);
  }
  console.log(`WARN: ${warns.length}`);
  for (const [rule, list] of group(warns)) {
    console.log(`  ${rule} (${list.length})`);
    for (const x of list.slice(0, 25)) console.log(`    ${x.path}  ${x.detail}`);
    if (list.length > 25) console.log(`    … ${list.length - 25} more in the CSV`);
  }

  // -------------------------------------------------------------------------
  // CSV
  // -------------------------------------------------------------------------
  const day = startedAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  const host = new URL(BASE).host.replace(/[^a-z0-9.-]/gi, "-");
  const out = path.resolve(ROOT, flags.out ?? `docs/seo/gsc/indexability-${day}${IS_PRODUCTION ? "" : `-${host}`}.csv`);
  const columns = [
    ["url", (r) => SITE + r.path],
    ["sources", (r) => [...r.sources].join("+")],
    ["page_type", (r) => pageType(r.path, stores, categories)],
    ["in_sitemap", (r) => (r.inSitemap ? "yes" : "no")],
    ["status", (r) => r.status],
    ["status_retry", (r) => r.retryStatus],
    ["redirects", (r) => r.redirects],
    ["final_status", (r) => r.finalStatus],
    ["final_path", (r) => r.offsite || r.finalPath],
    ["content_type", (r) => r.contentType],
    ["x_robots_tag", (r) => r.xRobots],
    ["meta_robots", (r) => r.metaRobots],
    ["noindex", (r) => (r.noindex ? "yes" : "no")],
    ["canonical", (r) => r.canonical],
    ["canonical_self", (r) => (r.canonical ? (r.canonicalSelf ? "yes" : "no") : "")],
    ["robots_txt_rule", (r) => r.robotsRule],
    ["robots_txt_blocked", (r) => (r.robotsBlocked ? "yes" : "no")],
    ["x_vercel_cache", (r) => r.cache],
    ["content_root", (r) => r.root],
    ["cards_in_main", (r) => r.cards],
    ["words_in_main", (r) => r.words],
    ["issues", (r) => r.issues.join(" ")],
    ["internal_links_count", (r) => r.links.length],
    ["internal_links", (r) => r.links.join(" ")],
  ];
  const sorted = all.sort((a, b) => a.path.localeCompare(b.path));
  const csv = [columns.map((c) => c[0]).join(","), ...sorted.map((r) => columns.map(([, f]) => csvCell(f(r))).join(","))].join("\n");
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, `${csv}\n`);
  console.log("");
  console.log(`CSV: ${path.relative(ROOT, out)} (${all.length} rows)`);
  console.log(`Done in ${Math.round((Date.now() - startedAt.getTime()) / 1000)} s`);
  process.exitCode = fails.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 2;
});
