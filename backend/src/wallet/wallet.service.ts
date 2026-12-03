import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, WalletTransactionType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async getMine(userId: string) {
    const wallet = await this.prisma.wallet.upsert({
      where: { userId },
      create: { userId },
      update: {},
      include: {
        transactions: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    return wallet;
  }

  async debitIn(
    tx: Prisma.TransactionClient,
    userId: string,
    amount: number,
    orderId: string,
  ) {
    const wallet = await tx.wallet.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
    const changed = await tx.wallet.updateMany({
      where: { id: wallet.id, balance: { gte: amount } },
      data: { balance: { decrement: amount } },
    });
    if (changed.count !== 1) throw new BadRequestException('Số dư ví không đủ');
    const updated = await tx.wallet.findUniqueOrThrow({
      where: { id: wallet.id },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.PAYMENT,
        amount: new Prisma.Decimal(amount).negated(),
        balanceAfter: updated.balance,
        orderId,
        description: `Thanh toán đơn hàng ${orderId.slice(0, 8)}`,
      },
    });
  }

  async creditRefundIn(
    tx: Prisma.TransactionClient,
    userId: string,
    amount: Prisma.Decimal,
    refundId: string,
    orderId: string,
  ) {
    const wallet = await tx.wallet.upsert({
      where: { userId },
      create: { userId, balance: amount },
      update: { balance: { increment: amount } },
    });
    const transaction = await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.REFUND,
        amount,
        balanceAfter: wallet.balance,
        orderId,
        refundId,
        description: `Hoàn tiền đơn hàng ${orderId.slice(0, 8)}`,
      },
    });
    return transaction;
  }

  async creditTopUpIn(
    tx: Prisma.TransactionClient,
    userId: string,
    amount: Prisma.Decimal,
    topUpId: string,
  ) {
    const wallet = await tx.wallet.upsert({
      where: { userId },
      create: { userId, balance: amount },
      update: { balance: { increment: amount } },
    });
    return tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: WalletTransactionType.TOP_UP,
        amount,
        balanceAfter: wallet.balance,
        topUpId,
        description: 'Nạp ví sàn qua ZaloPay Sandbox',
      },
    });
  }
}
