-- One row per store per scrape run (run.ts), for the relative check in
-- src/scrapers/ingestion-health.ts and a record of when each store last scraped
-- cleanly.
CREATE TYPE "IngestionStatus" AS ENUM ('ok', 'dropped', 'below_floor', 'error');

CREATE TABLE "IngestionRun" (
    "id" TEXT NOT NULL,
    "store" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "status" "IngestionStatus" NOT NULL,
    "offers" INTEGER,
    "running" INTEGER,
    "created" INTEGER,
    "updated" INTEGER,
    "error" TEXT,

    CONSTRAINT "IngestionRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IngestionRun_store_startedAt_idx" ON "IngestionRun"("store", "startedAt");

-- Closed to Supabase's anon/authenticated API like the other tables
-- (prisma/rls_setup.sql). Prisma connects as the owner and is not affected.
ALTER TABLE "IngestionRun" ENABLE ROW LEVEL SECURITY;
