ALTER TYPE "WalletTransactionType" ADD VALUE 'TOP_UP';

CREATE TYPE "WalletTopUpStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

CREATE TABLE "wallet_topups" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "providerOrderId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "status" "WalletTopUpStatus" NOT NULL DEFAULT 'PENDING',
  "payUrl" TEXT,
  "transactionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidAt" TIMESTAMP(3),
  CONSTRAINT "wallet_topups_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "wallet_topups_providerOrderId_key" ON "wallet_topups"("providerOrderId");
CREATE UNIQUE INDEX "wallet_topups_transactionId_key" ON "wallet_topups"("transactionId");
CREATE INDEX "wallet_topups_userId_createdAt_idx" ON "wallet_topups"("userId", "createdAt");
ALTER TABLE "wallet_topups" ADD CONSTRAINT "wallet_topups_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "wallet_transactions" ADD COLUMN "topUpId" TEXT;
CREATE UNIQUE INDEX "wallet_transactions_topUpId_key" ON "wallet_transactions"("topUpId");
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_topUpId_fkey"
  FOREIGN KEY ("topUpId") REFERENCES "wallet_topups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
