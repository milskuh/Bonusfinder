// src/lib/mcp/guard.ts
// Request guards for the public /mcp endpoint: body size, JSON-RPC batch size and
// rate-limit bucket selection. Pure (no DB, no network) — tested in guard.test.ts.
//
// Why a separate bucket for AI platforms: Claude calls remote MCP servers from
// Anthropic's cloud, from one published egress range shared by every Claude user.
// A normal per-IP limit would let one busy minute on Claude lock out all Claude
// users at once, so those IPs share a larger bucket. Everyone else (scripts,
// other clients, someone hammering the endpoint) gets the normal per-IP limit.
// The client IP comes from Vercel's x-forwarded-for, which Vercel overwrites, so
// a caller can't claim to be in the shared range.

/** Anthropic's published outbound range for MCP tool calls (platform docs, IP addresses). */
const DEFAULT_SHARED_RANGES = ["160.79.104.0/21"];

/** Largest accepted request body. A real MCP request is well under 10 KB. */
export const MAX_BODY_BYTES = 32 * 1024;

/** JSON-RPC batching was dropped from MCP (2025-06-18); accept at most one message per POST. */
export const MAX_BATCH = 1;

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

/** True when the IPv4 address `ip` falls inside `cidr` ("a.b.c.d/n"). IPv6 → false. */
export function ipv4InCidr(ip: string, cidr: string): boolean {
  const [base, bitsStr] = cidr.split("/");
  const bits = Number(bitsStr);
  const ipN = ipv4ToInt(ip.replace(/^::ffff:/, ""));
  const baseN = ipv4ToInt(base ?? "");
  if (ipN == null || baseN == null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const size = 2 ** (32 - bits);
  return Math.floor(ipN / size) === Math.floor(baseN / size);
}

/** Shared-egress ranges: the default plus any in MCP_SHARED_IP_RANGES (comma-separated CIDRs). */
export function sharedRanges(env: string | undefined = process.env.MCP_SHARED_IP_RANGES): string[] {
  const extra = (env ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...DEFAULT_SHARED_RANGES, ...extra];
}

/**
 * The rate-limit identity for an IP. IPv6 clients usually control a whole /64,
 * so they are keyed by that prefix — otherwise rotating addresses inside it
 * would give a fresh bucket per request. IPv4 (and IPv4-mapped) stays per address.
 */
export function rateLimitKey(ip: string): string {
  const v4 = ip.replace(/^::ffff:/i, "");
  if (!v4.includes(":")) return v4;
  const [head, tail = ""] = v4.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = v4.includes("::")
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** Which rate-limit bucket an IP belongs to. */
export function rateLimitKindFor(ip: string, ranges = sharedRanges()): "mcp" | "mcpShared" {
  return ranges.some((r) => ipv4InCidr(ip, r)) ? "mcpShared" : "mcp";
}

export type BodyCheck =
  | { ok: true; body: unknown }
  | { ok: false; status: number; message: string };

/**
 * Read and validate the request body before it reaches the MCP transport:
 * bounded size, valid JSON, and no JSON-RPC batches (one message per POST), so a
 * single request can't fan out into many tool calls.
 */
export async function readMcpBody(req: Request): Promise<BodyCheck> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) {
    return { ok: false, status: 415, message: "Content-Type must be application/json" };
  }
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) {
    return { ok: false, status: 413, message: "Request body too large" };
  }
  const text = await readCapped(req, MAX_BODY_BYTES);
  if (text == null) {
    return { ok: false, status: 413, message: "Request body too large" };
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, status: 400, message: "Parse error: invalid JSON" };
  }
  if (Array.isArray(body) && body.length > MAX_BATCH) {
    return { ok: false, status: 400, message: "JSON-RPC batches are not supported" };
  }
  return { ok: true, body };
}

/**
 * Read the body as text, stopping (and returning null) as soon as it passes
 * `max` bytes — a chunked upload without Content-Length is never buffered whole.
 */
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * Per-instance cap on tool requests running at once. The rate limit spreads
 * load over time; this caps it at any moment, so a burst can't queue work on
 * the instance's single database connection. Over the cap → 503, retry later.
 */
export const MAX_IN_FLIGHT = 4;
let inFlight = 0;

export function tryAcquireSlot(): boolean {
  if (inFlight >= MAX_IN_FLIGHT) return false;
  inFlight++;
  return true;
}

export function releaseSlot(): void {
  inFlight = Math.max(0, inFlight - 1);
}
