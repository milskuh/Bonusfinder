-- CreateEnum
CREATE TYPE "DealKind" AS ENUM ('price', 'multi_buy', 'free_items', 'half_price', 'percent_off', 'amount_off', 'weight_price', 'from_price', 'tiered', 'label', 'unknown');

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "dealKind" "DealKind",
ADD COLUMN     "dealMinQuantity" INTEGER,
ADD COLUMN     "itemPrice" DECIMAL(10,2);

