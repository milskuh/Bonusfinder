-- One AH deal on a group of products ("AH Scharrelkipkluifjes, -hapjes of
-- -vleugels, 1 euro korting") covers several prices. salePrice and
-- originalPrice stay the cheapest product's; these hold the dearest, so the
-- card can show "€ 2,59–5,25, was € 3,59–6,25". Null when there is one price.
-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "salePriceMax" DECIMAL(10,2),
ADD COLUMN     "originalPriceMax" DECIMAL(10,2);
