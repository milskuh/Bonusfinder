// Prisma client singleton. In dev, Next.js hot-reload re-evaluates modules on
// every change; without caching on `globalThis` that spawns a new client (and a
// new connection pool) each time, quickly exhausting Postgres connections.
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * On Vercel every function instance gets its own Prisma pool, and Prisma's
 * default pool size is several connections. Supabase's pooler caps clients (15
 * in session mode), so a burst of instances runs out ("max clients reached").
 * One connection per instance is enough for serverless: if DATABASE_URL doesn't
 * set connection_limit, use 1. Scripts (scrapers, ingest) keep Prisma's default.
 */
export function serverlessDatabaseUrl(
  url: string | undefined,
  onVercel = Boolean(process.env.VERCEL),
): string | undefined {
  if (!url || !onVercel || /[?&]connection_limit=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}connection_limit=1`;
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: serverlessDatabaseUrl(process.env.DATABASE_URL),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
