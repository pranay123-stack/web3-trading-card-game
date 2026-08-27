/*
  Warnings:

  - Changed the type of `unitPriceWei` on the `MarketplaceListing` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `totalPriceWei` on the `MarketplaceSale` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.
  - Changed the type of `feeWei` on the `MarketplaceSale` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- AlterTable
ALTER TABLE "MarketplaceListing" DROP COLUMN "unitPriceWei",
ADD COLUMN     "unitPriceWei" DECIMAL(78,0) NOT NULL;

-- AlterTable
ALTER TABLE "MarketplaceSale" DROP COLUMN "totalPriceWei",
ADD COLUMN     "totalPriceWei" DECIMAL(78,0) NOT NULL,
DROP COLUMN "feeWei",
ADD COLUMN     "feeWei" DECIMAL(78,0) NOT NULL;

-- CreateIndex
CREATE INDEX "MarketplaceListing_status_unitPriceWei_idx" ON "MarketplaceListing"("status", "unitPriceWei");
