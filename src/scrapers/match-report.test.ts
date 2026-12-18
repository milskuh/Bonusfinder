// Guard for match-report.ts: the report must never write to the database.
// Reads the script's source (importing it would run the report) and fails on any
// Prisma write call, any writing SQL keyword, or any raw execute other than the
// two statements that make each transaction read-only and time-limited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Line endings normalised: a Windows checkout (core.autocrlf) has CRLF.
const source = readFileSync(join(__dirname, "match-report.ts"), "utf8").replace(/\r\n/g, "\n");
// Comments may mention the forbidden words; only the code counts.
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

test("match-report: no Prisma write calls", () => {
  const writes = code.match(/\.(create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\s*\(/g);
  assert.equal(writes, null);
});

test("match-report: no writing SQL", () => {
  const sql = code.match(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|MERGE)\b/g);
  assert.equal(sql, null);
});

test("match-report: raw executes only make the transaction read-only and time-limited", () => {
  assert.match(code, /const READ_ONLY = "SET TRANSACTION READ ONLY";/);
  assert.match(code, /const TIMEOUT = "SET LOCAL statement_timeout = \d+";/);
  const executes = code.match(/\$executeRaw\w*\([^)]*\)/g) ?? [];
  assert.deepEqual(executes, ["$executeRawUnsafe(READ_ONLY)", "$executeRawUnsafe(TIMEOUT)"]);
});

test("match-report: every query goes through readOnly()", () => {
  // The only awaited db call is readOnly()'s own transaction, which starts with the two SET statements.
  const awaited = code.match(/await db\.[^\n]*/g) ?? [];
  assert.deepEqual(awaited, [
    "await db.$transaction([db.$executeRawUnsafe(READ_ONLY), db.$executeRawUnsafe(TIMEOUT), query]);",
  ]);
  // Every other query is handed to readOnly() as an unawaited PrismaPromise.
  const queries = code.match(/db\.(\w+)\.(findMany|findFirst|findUnique|count|aggregate|groupBy)\(|db\.\$queryRaw/g) ?? [];
  const wrapped = code.match(/readOnly\(\s*db\./g) ?? [];
  assert.equal(wrapped.length, queries.length);
});
