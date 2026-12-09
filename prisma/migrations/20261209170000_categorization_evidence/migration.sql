-- Categorisation redesign, rollout step 2: store the evidence the categoriser
-- needs, so a category can be recomputed without re-scraping.
-- See CATEGORIZATION_REDESIGN.md §4.1 and §5.
--
-- Additive only: two nullable columns, no defaults, no data change. Safe to apply
-- while the current master code is running (it never reads or writes them).
--
-- IMPORTANT: apply this (`prisma migrate deploy`) BEFORE code that writes these
-- columns reaches master, or the scrape transaction fails. No `npm run db:fts`
-- needed (no searchable column changed).

-- AlterTable
ALTER TABLE "Product" ADD COLUMN "description" TEXT;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN "storeCategory" TEXT;
