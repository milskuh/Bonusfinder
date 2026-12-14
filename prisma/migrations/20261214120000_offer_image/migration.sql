-- Each offer keeps its own photo (src/scrapers/persist.ts). Product.imageUrl is
-- shared by every deal on that product, so one store's dead link blanked another
-- deal's card. The card shows Offer.imageUrl and falls back to Product.imageUrl.
-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "imageUrl" TEXT;

-- Start every offer on its product's photo (what the card showed until now), so
-- the next scrape only writes the offers whose own photo differs.
UPDATE "Offer" o SET "imageUrl" = p."imageUrl" FROM "Product" p WHERE p."id" = o."productId";
