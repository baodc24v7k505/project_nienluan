ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'WALLET';
ALTER TABLE "return_requests" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "return_requests" ALTER COLUMN "status" TYPE TEXT USING "status"::TEXT;
ALTER TYPE "ReturnStatus" RENAME TO "ReturnStatus_old";
CREATE TYPE "ReturnStatus" AS ENUM ('REQUESTED', 'SELLER_APPROVED', 'SELLER_REJECTED', 'APPROVED', 'REJECTED', 'REFUNDED');
UPDATE "return_requests" SET "status" = CASE
  WHEN "status" = 'APPROVED' THEN 'SELLER_APPROVED'
  WHEN "status" = 'REJECTED' THEN 'SELLER_REJECTED'
  WHEN "status" = 'RECEIVED' THEN 'REFUNDED'
  ELSE "status"
END;
ALTER TABLE "return_requests" ALTER COLUMN "status" TYPE "ReturnStatus" USING "status"::"ReturnStatus";
ALTER TABLE "return_requests" ALTER COLUMN "status" SET DEFAULT 'REQUESTED';
DROP TYPE "ReturnStatus_old";

ALTER TABLE "return_requests" RENAME COLUMN "resolution" TO "sellerResolution";
ALTER TABLE "return_requests" ADD COLUMN "adminResolution" TEXT;
ALTER TABLE "return_requests" ADD COLUMN "sellerReviewedAt" TIMESTAMP(3);
ALTER TABLE "return_requests" ADD COLUMN "adminReviewedAt" TIMESTAMP(3);

CREATE TYPE "WalletTransactionType" AS ENUM ('PAYMENT', 'REFUND');

CREATE TABLE "wallets" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "wallets_userId_key" ON "wallets"("userId");
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "wallet_transactions" (
  "id" TEXT NOT NULL,
  "walletId" TEXT NOT NULL,
  "type" "WalletTransactionType" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "balanceAfter" DECIMAL(12,2) NOT NULL,
  "orderId" TEXT,
  "refundId" TEXT,
  "description" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "wallet_transactions_refundId_key" ON "wallet_transactions"("refundId");
CREATE INDEX "wallet_transactions_walletId_createdAt_idx" ON "wallet_transactions"("walletId", "createdAt");
CREATE INDEX "wallet_transactions_orderId_idx" ON "wallet_transactions"("orderId");
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_walletId_fkey"
  FOREIGN KEY ("walletId") REFERENCES "wallets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_refundId_fkey"
  FOREIGN KEY ("refundId") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
