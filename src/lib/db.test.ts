// Unit test for the serverless connection cap. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { serverlessDatabaseUrl } from "./db";

test("Vercel gets one connection per instance unless the URL says otherwise", () => {
  const base = "postgresql://u:p@host:5432/postgres";
  assert.equal(serverlessDatabaseUrl(base, true), `${base}?connection_limit=1`);
  assert.equal(serverlessDatabaseUrl(`${base}?sslmode=require`, true), `${base}?sslmode=require&connection_limit=1`);
  assert.equal(serverlessDatabaseUrl(`${base}?connection_limit=3`, true), `${base}?connection_limit=3`);
  assert.equal(serverlessDatabaseUrl(base, false), base);
  assert.equal(serverlessDatabaseUrl(undefined, true), undefined);
});
