-- Each offer links to its own store's page; Product.url is shared across stores.
ALTER TABLE "Offer" ADD COLUMN "url" TEXT;
