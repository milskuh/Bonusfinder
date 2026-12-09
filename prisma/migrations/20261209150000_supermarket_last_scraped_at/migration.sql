-- When Bonusfinder last fetched this store's offers (set by every successful
-- scrape in src/scrapers/persist.ts). Shown on the store and category pages as
-- "Laatst bijgewerkt" and in the source line ("opgehaald ...").
--
-- Additive only: a nullable column, no default, no data change. The app and
-- the scraper tolerate the column being absent, but apply this
-- (`prisma migrate deploy`) before merging so the pages show the time.
ALTER TABLE "Supermarket" ADD COLUMN "lastScrapedAt" TIMESTAMP(3);
