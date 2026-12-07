// scripts/weekly-scrape.mjs
// Weekly home scrape for the stores GitHub Actions can't reach (Hoogvliet's bot
// check and Gall's firewall block datacenter IPs, see src/scrapers/run.ts).
// Run it from any computer on a home connection, ideally Wednesday morning
// (Hoogvliet's promo week starts Wednesday):
//
//   Windows: double-click weekly-scrape.cmd in the project folder
//   Any OS:  npm run scrape:weekly
//            npm run scrape:weekly -- --dry    (scrape only, no DB writes)
//
// It updates the code (when there are no local changes), installs dependencies
// if needed, checks .env, scrapes, writes a log to logs/ and ends with a short
// summary per store. Exit code 1 means at least one store didn't get through.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const STORES = ["hoogvliet", "gall"];
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const passArgs = process.argv.slice(2);
process.chdir(ROOT);

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

// One command string through the shell: on Windows npm/npx are .cmd files that
// only start through a shell, and Node warns when args are passed separately.
function run(command) {
  return spawnSync(command, { stdio: "inherit", shell: true }).status === 0;
}

// 1. Node version
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 20) fail(`Node.js ${process.versions.node} is too old. Install Node 24 from https://nodejs.org`);

// 2. Database settings (.env is never committed, so copy it to each computer by hand)
if (!existsSync(".env")) {
  fail(
    "No .env file in " + ROOT + ".\n" +
      "  Copy .env from the project folder on your main PC into this folder.\n" +
      "  It holds the database passwords: keep it off GitHub, chat and email.",
  );
}
const env = readFileSync(".env", "utf8");
for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
  if (!new RegExp(`^${key}=\\S+`, "m").test(env)) fail(`.env has no value for ${key}.`);
}

// 3. Latest code, but never over local changes
if (existsSync(".git")) {
  const dirty = spawnSync("git", ["status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" });
  if (dirty.status !== 0) {
    console.log("(git not available, using the code as it is)");
  } else if (dirty.stdout.trim()) {
    console.log("(local code changes present, skipping the update and using the code as it is)");
  } else {
    console.log("▶ Updating the code…");
    if (!run("git pull --ff-only")) console.log("(update failed, using the code as it is)");
  }
}

// 4. Dependencies, only when missing or the lockfile changed
const installed = join("node_modules", ".package-lock.json");
if (!existsSync(installed) || statSync("package-lock.json").mtimeMs > statSync(installed).mtimeMs) {
  console.log("▶ Installing dependencies (first run or after an update, takes a minute)…");
  if (!run("npm ci")) fail("npm ci failed, see the messages above.");
}

// 5. Scrape, showing the output live and saving it to logs/
mkdirSync("logs", { recursive: true });
const now = new Date();
const pad = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
const logPath = join("logs", `weekly-scrape-${stamp}.log`);
const log = createWriteStream(logPath);
let output = "";

const child = spawn(["npx tsx src/scrapers/run.ts", ...STORES, ...passArgs].join(" "), {
  shell: true,
  env: { ...process.env, SCRAPE_DEBUG: "1" },
});
for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
  stream.on("data", (chunk) => {
    target.write(chunk);
    log.write(chunk);
    output += chunk;
  });
}

child.on("close", (code) => {
  log.end();
  // 6. One line per store. run.ts exits 0 when only these best-effort stores
  // fail, so read the result from its output instead of its exit code.
  const blocks = output.split("▶ Scraping ").slice(1);
  let failed = code !== 0;
  console.log("\n──────── Summary ────────");
  for (const block of blocks) {
    const name = block.slice(0, block.indexOf(" ("));
    const saved = block.match(/Saved: (\d+) new, (\d+) updated/);
    const found = block.match(/Found (\d+) offers/);
    if (saved) {
      console.log(`✔ ${name}: saved (${saved[1]} new, ${saved[2]} updated)`);
    } else if (found && !block.includes("✖")) {
      console.log(`✔ ${name}: found ${found[1]} offers (dry run, nothing saved)`);
    } else {
      failed = true;
      const why = /Client Challenge|403/.test(block)
        ? "blocked by the store's bot check. Try again later today."
        : "failed, see the log.";
      console.log(`✖ ${name}: ${why}`);
    }
  }
  if (blocks.length === 0) failed = true;
  console.log(`Log: ${join(ROOT, logPath)}`);
  process.exit(failed ? 1 : 0);
});
