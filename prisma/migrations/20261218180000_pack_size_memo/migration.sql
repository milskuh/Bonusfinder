-- Remember the pack size a store's product data gave for a deal, so the scraper
-- asks once per deal instead of every night (src/scrapers/size-memo.ts).
-- Additive only: one new table; nothing existing changes, and the site reads
-- nothing from it.

-- CreateTable
CREATE TABLE "PackSizeMemo" (
    "store" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "contentAmount" DECIMAL(10,3),
    "contentUnit" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PackSizeMemo_pkey" PRIMARY KEY ("store","key")
);

-- Close the table to the Supabase API, as prisma/rls_setup.sql does for the
-- others. The app connects as postgres (BYPASSRLS), so it is unaffected.
ALTER TABLE "PackSizeMemo" ENABLE ROW LEVEL SECURITY;
