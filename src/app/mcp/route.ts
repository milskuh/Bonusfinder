// src/app/mcp/route.ts
// Remote MCP endpoint: https://checkdebonus.nl/mcp (Streamable HTTP transport).
//
// Stateless: every POST gets a fresh server + transport and a plain JSON response
// (no SSE stream, no session id). That fits Vercel's serverless functions — no
// long-lived connection, no session store — and all three tools are read-only,
// public and quick, so there is nothing to stream or resume. GET (the optional
// server→client SSE stream) and DELETE (session teardown) answer 405, as the spec
// allows for a server that offers neither.
//
// No auth on purpose: the tools expose the same public offer data as the site
// (offers, products, store names — never users, favourites or baskets).
//
// Abuse protection, in order: a per-IP rate limit with a larger shared bucket for
// AI-platform egress IPs (guard.ts), a 32 KB body cap, one JSON-RPC message per
// request, at most 4 requests in flight per instance, a 3-second statement
// timeout per query (queries.ts) and the MCP's own 2-minute in-process cache. It lives outside /api/ so middleware.ts's limiter doesn't double-count.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createCheckDeBonusMcpServer } from "@/lib/mcp/server";
import { rateLimitKey, rateLimitKindFor, readMcpBody, releaseSlot, tryAcquireSlot } from "@/lib/mcp/guard";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Public, unauthenticated, read-only: any origin may call it (browser-based
// clients such as MCP Inspector in direct mode need this).
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function jsonRpcError(status: number, code: number, message: string, headers?: HeadersInit) {
  return withCors(
    Response.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status, headers }),
  );
}

export async function POST(req: Request): Promise<Response> {
  // 1. Rate limit before any parsing or DB work. Fail-open like middleware.ts: a
  //    limiter outage must not take the endpoint down.
  try {
    const ip = clientIp(req);
    const rl = await checkRateLimit(`mcp:${rateLimitKey(ip)}`, rateLimitKindFor(ip));
    if (!rl.ok) {
      const retryAfter = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
      return jsonRpcError(429, -32000, "Too many requests, retry later.", {
        "Retry-After": String(retryAfter),
      });
    }
  } catch {
    // allow
  }

  // 2. Bounded, single-message body (see guard.ts).
  const checked = await readMcpBody(req);
  if (!checked.ok) {
    return jsonRpcError(checked.status, checked.message.startsWith("Parse") ? -32700 : -32600, checked.message);
  }

  // 3. At most MAX_IN_FLIGHT requests per instance at once (guard.ts).
  if (!tryAcquireSlot()) {
    return jsonRpcError(503, -32000, "Server busy, retry shortly.", { "Retry-After": "2" });
  }

  const server = createCheckDeBonusMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return withCors(await transport.handleRequest(req, { parsedBody: checked.body }));
  } catch (err) {
    console.error("[POST /mcp]", err);
    return jsonRpcError(500, -32603, "Internal server error");
  } finally {
    // In JSON-response mode the body is fully built before handleRequest
    // resolves, so closing here doesn't cut the response short.
    releaseSlot();
    await server.close().catch(() => {});
  }
}

function methodNotAllowed(): Response {
  return jsonRpcError(405, -32000, "Method not allowed. Send MCP requests as POST to this URL.", {
    Allow: "POST, OPTIONS",
  });
}

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
