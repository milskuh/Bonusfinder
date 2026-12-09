-- Rollout step 4 of CATEGORIZATION_REDESIGN.md: the classifier's cache (§4.3, §5).
-- Additive only: a new enum and a new table; nothing existing changes.

-- CreateEnum
CREATE TYPE "ClassifierConfidence" AS ENUM ('high', 'medium', 'low');

-- CreateTable
CREATE TABLE "ProductClassification" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "isFood" BOOLEAN NOT NULL,
    "confidence" "ClassifierConfidence" NOT NULL,
    "outsideAllowed" "Category",
    "reason" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductClassification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductClassification_productId_key" ON "ProductClassification"("productId");

-- AddForeignKey
ALTER TABLE "ProductClassification" ADD CONSTRAINT "ProductClassification_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
