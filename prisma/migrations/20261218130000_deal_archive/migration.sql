-- Keep offers that have ended. persist.ts deletes an Offer row once it is past
-- its validUntil; from now on it first copies the row here, under the Offer's
-- own id (src/scrapers/deal-archive.ts). Additive only: one new table; nothing
-- existing changes, and nothing the site reads yet.

-- CreateTable
CREATE TABLE "DealArchive" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "supermarketId" TEXT NOT NULL,
    "salePrice" DECIMAL(10,2),
    "originalPrice" DECIMAL(10,2),
    "salePriceMax" DECIMAL(10,2),
    "originalPriceMax" DECIMAL(10,2),
    "discountPercent" INTEGER,
    "offerText" TEXT,
    "dealKind" "DealKind",
    "dealMinQuantity" INTEGER,
    "itemPrice" DECIMAL(10,2),
    "pricePerUnit" DECIMAL(12,4),
    "pricePerUnitOf" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealArchive_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DealArchive_productId_validFrom_idx" ON "DealArchive"("productId", "validFrom");

-- CreateIndex
CREATE INDEX "DealArchive_supermarketId_validFrom_idx" ON "DealArchive"("supermarketId", "validFrom");

-- AddForeignKey
ALTER TABLE "DealArchive" ADD CONSTRAINT "DealArchive_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealArchive" ADD CONSTRAINT "DealArchive_supermarketId_fkey" FOREIGN KEY ("supermarketId") REFERENCES "Supermarket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Close the table to the Supabase API, as prisma/rls_setup.sql does for the
-- others. Production's ensure_rls trigger would do this too, but it fails
-- silently. The app connects as postgres (BYPASSRLS), so it is unaffected.
ALTER TABLE "DealArchive" ENABLE ROW LEVEL SECURITY;
