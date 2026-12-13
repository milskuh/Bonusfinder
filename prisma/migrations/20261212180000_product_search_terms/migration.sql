-- Rollout step 3 of SEARCH_REDESIGN.md: the search-terms cache (§4.1, §5) and
-- the one-off override table (§4.6, D4). Additive only: two new tables; nothing
-- existing changes, and nothing the site reads yet.

-- CreateTable
CREATE TABLE "ProductSearchTerms" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "terms" TEXT[],
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductSearchTerms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchTermOverride" (
    "productMatchKey" TEXT NOT NULL,
    "add" TEXT[],
    "remove" TEXT[],
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchTermOverride_pkey" PRIMARY KEY ("productMatchKey")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductSearchTerms_productId_key" ON "ProductSearchTerms"("productId");

-- AddForeignKey
ALTER TABLE "ProductSearchTerms" ADD CONSTRAINT "ProductSearchTerms_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Close both tables to the Supabase API, as prisma/rls_setup.sql does for the
-- others. Production's ensure_rls trigger would do this too, but it fails
-- silently. The app connects as postgres (BYPASSRLS), so it is unaffected.
ALTER TABLE "ProductSearchTerms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SearchTermOverride" ENABLE ROW LEVEL SECURITY;
