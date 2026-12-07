// Unit tests for the /mcp request guards. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_BODY_BYTES,
  MAX_IN_FLIGHT,
  ipv4InCidr,
  rateLimitKey,
  rateLimitKindFor,
  readMcpBody,
  releaseSlot,
  sharedRanges,
  tryAcquireSlot,
} from "./guard";

test("CIDR matching", () => {
  assert.ok(ipv4InCidr("160.79.104.1", "160.79.104.0/21"));
  assert.ok(ipv4InCidr("160.79.111.255", "160.79.104.0/21"));
  assert.ok(!ipv4InCidr("160.79.112.0", "160.79.104.0/21"));
  assert.ok(ipv4InCidr("::ffff:160.79.105.9", "160.79.104.0/21"));
  assert.ok(!ipv4InCidr("2001:db8::1", "160.79.104.0/21"));
  assert.ok(!ipv4InCidr("unknown", "160.79.104.0/21"));
  assert.ok(!ipv4InCidr("1.2.3.4", "garbage"));
  assert.ok(!ipv4InCidr("999.1.1.1", "0.0.0.0/0"));
});

test("Anthropic egress gets the shared bucket, everyone else the per-IP one", () => {
  assert.equal(rateLimitKindFor("160.79.106.20"), "mcpShared");
  assert.equal(rateLimitKindFor("84.12.3.4"), "mcp");
  assert.equal(rateLimitKindFor("unknown"), "mcp");
  assert.deepEqual(sharedRanges(" 10.0.0.0/8 , "), ["160.79.104.0/21", "10.0.0.0/8"]);
});

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://x/mcp", { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

test("body guard accepts one JSON-RPC message", async () => {
  const r = await readMcpBody(post('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'));
  assert.ok(r.ok);
});

test("body guard rejects batches, bad JSON and oversized bodies", async () => {
  const one = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
  const batch = await readMcpBody(post(`[${one},${one}]`));
  assert.ok(!batch.ok && batch.status === 400);

  const bad = await readMcpBody(post("{nope"));
  assert.ok(!bad.ok && bad.status === 400);

  const big = await readMcpBody(post(`"${"a".repeat(MAX_BODY_BYTES)}"`));
  assert.ok(!big.ok && big.status === 413);

  const declared = await readMcpBody(post(one, { "content-length": String(MAX_BODY_BYTES + 1) }));
  assert.ok(!declared.ok && declared.status === 413);
});

test("IPv6 clients are keyed by their /64, IPv4 per address", () => {
  assert.equal(rateLimitKey("2001:db8:abcd:12:1::5"), "2001:db8:abcd:12::/64");
  assert.equal(rateLimitKey("2001:0db8:abcd:0012:ffff:1:2:3"), "2001:db8:abcd:12::/64");
  assert.equal(rateLimitKey("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(rateLimitKey("2001:DB8::2"), rateLimitKey("2001:db8::1"));
  assert.equal(rateLimitKey("84.12.3.4"), "84.12.3.4");
  assert.equal(rateLimitKey("::ffff:84.12.3.4"), "84.12.3.4");
  assert.equal(rateLimitKey("unknown"), "unknown");
});

test("body guard requires a JSON content type", async () => {
  const r = await readMcpBody(new Request("http://x/mcp", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }));
  assert.ok(!r.ok && r.status === 415);
});

test("body guard stops reading a chunked body once it passes the cap", async () => {
  let pulled = 0;
  const chunk = new Uint8Array(8 * 1024).fill(0x61);
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      pulled++;
      if (pulled > 1000) c.close();
      else c.enqueue(chunk);
    },
  });
  const req = new Request("http://x/mcp", {
    method: "POST",
    body: stream,
    headers: { "content-type": "application/json" },
    duplex: "half",
  } as RequestInit);
  const r = await readMcpBody(req);
  assert.ok(!r.ok && r.status === 413);
  assert.ok(pulled < 10, `read ${pulled} chunks`);
});

test("in-flight slots cap concurrent requests and free up again", () => {
  for (let i = 0; i < MAX_IN_FLIGHT; i++) assert.ok(tryAcquireSlot());
  assert.ok(!tryAcquireSlot());
  releaseSlot();
  assert.ok(tryAcquireSlot());
  for (let i = 0; i < MAX_IN_FLIGHT; i++) releaseSlot();
  releaseSlot(); // never goes negative
  assert.ok(tryAcquireSlot());
  releaseSlot();
});
