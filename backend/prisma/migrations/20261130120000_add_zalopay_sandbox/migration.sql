ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'ZALOPAY';

ALTER TABLE "payments" ADD COLUMN "zalopayTransId" TEXT;
CREATE UNIQUE INDEX "payments_zalopayTransId_key" ON "payments"("zalopayTransId");
