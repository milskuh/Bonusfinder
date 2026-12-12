-- Search redesign, step 4 (SEARCH_REDESIGN.md §4.2, SEARCH_SWITCH_PLAN.md):
-- two new Product columns. Additive only; today's searchVector is untouched.
-- The trigger that fills searchWords and its GIN index are in
-- prisma/search_setup.sql (npm run db:search-setup), run after this migration.

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "searchTerms" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "searchWords" tsvector;
