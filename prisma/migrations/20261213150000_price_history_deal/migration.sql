-- AlterTable
ALTER TABLE "PriceHistory" ADD COLUMN     "dealKind" "DealKind",
ADD COLUMN     "dealMinQuantity" INTEGER,
ADD COLUMN     "itemPrice" DECIMAL(10,2);
