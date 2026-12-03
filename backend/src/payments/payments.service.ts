import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MomoService } from './momo.service';
import { MomoCallbackDto } from './dto/momo-callback.dto';
import { ZaloPayService } from './zalopay.service';
import {
  ZaloPayCallbackDto,
  ZaloPayReturnDto,
} from './dto/zalopay-callback.dto';
import { requestRefund, syncPayment, transact } from '../common/commerce';
import { OrdersService } from '../orders/orders.service';
import { WalletService } from '../wallet/wallet.service';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly momoService: MomoService,
    private readonly zaloPayService: ZaloPayService,
    private readonly orders: OrdersService,
    private readonly wallet: WalletService,
  ) {}

  async createWalletTopUp(customerId: string, amount: number) {
    const topUp = await transact(this.prisma, async (tx) => {
      await tx.wallet.upsert({
        where: { userId: customerId },
        create: { userId: customerId },
        update: {},
      });
      const date = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: '2-digit',
        month: '2-digit',
        day: '2-digit',
      })
        .format(new Date())
        .split('/')
        .reverse()
        .join('');
      return tx.walletTopUp.create({
        data: {
          userId: customerId,
          providerOrderId: `${date}_${randomUUID().replaceAll('-', '')}`,
          amount,
        },
      });
    });
    const { payUrl } = await this.zaloPayService.createPayment({
      orderId: `WALLET-${topUp.id.slice(0, 8)}`,
      customerId,
      providerOrderId: topUp.providerOrderId,
      amount,
      createdAt: topUp.createdAt,
      description: `Nap vi san ${topUp.id.slice(0, 8)}`,
    });
    await this.prisma.walletTopUp.update({
      where: { id: topUp.id },
      data: { payUrl },
    });
    return { payUrl };
  }

  async createZaloPayPayment(customerId: string, orderId: string) {
    await this.orders.expireUnpaid();
    const attempt = await transact(this.prisma, async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, customerId },
        include: {
          shopOrders: true,
          paymentAttempts: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.paymentMethod !== 'ZALOPAY')
        throw new BadRequestException('Đơn không sử dụng ZaloPay');
      if (!['PENDING', 'FAILED'].includes(order.paymentStatus))
        throw new ConflictException('Đơn đã được thanh toán');
      if (
        order.shopOrders.some((shopOrder) => shopOrder.status !== 'PENDING') ||
        (order.expiresAt && order.expiresAt <= new Date())
      )
        throw new BadRequestException(
          'Đơn đã hủy hoặc hết hạn. Vui lòng đặt đơn mới',
        );
      const previous = order.paymentAttempts[0];
      if (previous?.payUrl) return previous;
      if (previous && previous.resultCode === null) return previous;

      const vietnamDate = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: '2-digit',
        month: '2-digit',
        day: '2-digit',
      })
        .format(new Date())
        .split('/')
        .reverse()
        .join('');
      return tx.paymentAttempt.create({
        data: {
          orderId,
          providerOrderId: `${vietnamDate}_${randomUUID().replaceAll('-', '')}`,
          requestId: randomUUID(),
          amount: order.totalAmount,
        },
      });
    });
    if (attempt.payUrl) return { payUrl: attempt.payUrl };
    const response = await this.zaloPayService.createPayment({
      orderId,
      customerId,
      providerOrderId: attempt.providerOrderId,
      amount: Number(attempt.amount),
      createdAt: attempt.createdAt,
    });
    await this.prisma.paymentAttempt.update({
      where: { id: attempt.id },
      data: { payUrl: response.payUrl, resultCode: 'CREATED' },
    });
    return response;
  }

  async confirmZaloPayCallback(dto: ZaloPayCallbackDto) {
    const callback = this.zaloPayService.verifyCallback(dto);
    if (!callback || dto.type !== 1)
      throw new ForbiddenException('Callback ZaloPay không hợp lệ');
    const appTransId =
      typeof callback.app_trans_id === 'string' ? callback.app_trans_id : '';
    const appId = Number(callback.app_id);
    const amount = Number(callback.amount);
    const transactionId =
      typeof callback.zp_trans_id === 'string' ||
      (typeof callback.zp_trans_id === 'number' &&
        Number.isSafeInteger(callback.zp_trans_id))
        ? String(callback.zp_trans_id)
        : '';
    if (!appTransId || !Number.isSafeInteger(amount) || !transactionId)
      throw new BadRequestException('Dữ liệu callback ZaloPay không đầy đủ');
    const topUp = await this.prisma.walletTopUp.findUnique({
      where: { providerOrderId: appTransId },
    });
    if (topUp)
      return this.recordZaloPayTopUpSuccess(
        appTransId,
        amount,
        transactionId,
        appId,
      );
    return this.recordZaloPaySuccess(appTransId, amount, transactionId, appId);
  }

  async confirmZaloPayReturn(dto: ZaloPayReturnDto) {
    if (!this.zaloPayService.verifyRedirect(dto))
      throw new ForbiddenException('Chữ ký chuyển hướng ZaloPay không hợp lệ');
    const topUp = await this.prisma.walletTopUp.findUnique({
      where: { providerOrderId: dto.apptransid },
    });
    if (topUp) {
      const query = await this.zaloPayService.queryOrder(dto.apptransid);
      if (query.return_code !== 1)
        return {
          success: false,
          walletTopUp: true,
          topUpId: topUp.id,
          pending: query.return_code === 3,
        };
      if (
        query.amount !== Number(topUp.amount) ||
        !query.zp_trans_id ||
        query.zp_trans_id <= 0
      )
        throw new BadRequestException('Kết quả nạp ví ZaloPay không khớp');
      const result = await this.recordZaloPayTopUpSuccess(
        dto.apptransid,
        query.amount,
        String(query.zp_trans_id),
        Number(dto.appid),
      );
      return { ...result, walletTopUp: true, topUpId: topUp.id, pending: false };
    }
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: { providerOrderId: dto.apptransid },
    });
    if (!attempt)
      throw new NotFoundException('Không tìm thấy giao dịch ZaloPay');
    const query = await this.zaloPayService.queryOrder(dto.apptransid);
    if (query.return_code !== 1)
      return {
        success: false,
        orderId: attempt.orderId,
        pending: query.return_code === 3,
      };
    if (query.amount === undefined || query.zp_trans_id === undefined)
      throw new BadRequestException('Kết quả truy vấn ZaloPay không đầy đủ');
    const result = await this.recordZaloPaySuccess(
      dto.apptransid,
      query.amount,
      String(query.zp_trans_id),
      Number(dto.appid),
    );
    return { ...result, pending: false };
  }

  private async recordZaloPayTopUpSuccess(
    providerOrderId: string,
    amount: number,
    transactionId: string,
    appId: number,
  ) {
    return transact(this.prisma, async (tx) => {
      const topUp = await tx.walletTopUp.findUnique({
        where: { providerOrderId },
      });
      if (!topUp)
        throw new NotFoundException('Không tìm thấy giao dịch nạp ví');
      if (
        !this.zaloPayService.isExpectedAppId(appId) ||
        amount !== Number(topUp.amount)
      )
        throw new BadRequestException('App ID hoặc số tiền nạp ví không khớp');
      if (topUp.status === 'PAID')
        return {
          success: true,
          orderId: topUp.id,
          message: 'Nạp ví đã được ghi nhận',
        };
      if (topUp.status !== 'PENDING')
        throw new ConflictException('Giao dịch nạp ví không còn hiệu lực');
      await tx.walletTopUp.update({
        where: { id: topUp.id },
        data: { status: 'PAID', transactionId, paidAt: new Date() },
      });
      await this.wallet.creditTopUpIn(
        tx,
        topUp.userId,
        topUp.amount,
        topUp.id,
      );
      return {
        success: true,
        orderId: topUp.id,
        message: 'Nạp ví đã được ghi nhận',
      };
    });
  }

  private async recordZaloPaySuccess(
    appTransId: string,
    amount: number,
    transactionId: string,
    appId: number,
  ) {
    await this.orders.expireUnpaid();
    return transact(this.prisma, async (tx) => {
      const attempt = await tx.paymentAttempt.findUnique({
        where: { providerOrderId: appTransId },
      });
      if (!attempt)
        throw new NotFoundException('Không tìm thấy giao dịch ZaloPay');
      const order = await tx.order.findUnique({
        where: { id: attempt.orderId },
        include: { payment: true, shopOrders: true },
      });
      if (!order || order.paymentMethod !== 'ZALOPAY')
        throw new NotFoundException('Không tìm thấy đơn ZaloPay');
      if (
        !this.zaloPayService.isExpectedAppId(appId) ||
        amount !== Number(attempt.amount) ||
        amount !== Number(order.totalAmount)
      )
        throw new BadRequestException(
          'Thông tin App ID hoặc số tiền không khớp',
        );
      if (attempt.resultCode === 'PAID')
        return {
          success: true,
          orderId: order.id,
          message: 'Đã ghi nhận thanh toán',
        };

      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: { resultCode: 'PAID', transactionId },
      });
      const alreadyCaptured = order.shopOrders.some(
        (shopOrder) => Number(shopOrder.paidAmount) > 0,
      );
      if (alreadyCaptured) {
        await tx.refund.create({
          data: {
            orderId: order.id,
            amount,
            reason: `Thanh toán ZaloPay trùng giao dịch ${transactionId}`,
          },
        });
      } else {
        for (const shopOrder of order.shopOrders) {
          await tx.shopOrder.update({
            where: { id: shopOrder.id },
            data: { paidAmount: shopOrder.totalAmount },
          });
          if (['CANCELLED', 'RETURNED'].includes(shopOrder.status))
            await requestRefund(
              tx,
              shopOrder.id,
              'Thanh toán ZaloPay đến sau khi đơn đã hủy/trả hàng',
            );
        }
        await tx.payment.update({
          where: { orderId: order.id },
          data: { zalopayTransId: transactionId, paidAt: new Date() },
        });
      }
      await syncPayment(tx, order.id);
      return {
        success: true,
        orderId: order.id,
        message: 'Đã ghi nhận thanh toán',
      };
    });
  }
  async createMomoPayment(customerId: string, orderId: string) {
    await this.orders.expireUnpaid();
    const attempt = await transact(this.prisma, async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, customerId },
        include: {
          shopOrders: true,
          paymentAttempts: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.paymentMethod !== 'MOMO')
        throw new BadRequestException('Đơn không sử dụng MoMo');
      if (!['PENDING', 'FAILED'].includes(order.paymentStatus))
        throw new ConflictException('Đơn đã được thanh toán');
      if (
        order.shopOrders.some((s) => s.status !== 'PENDING') ||
        (order.expiresAt && order.expiresAt <= new Date())
      )
        throw new BadRequestException(
          'Đơn đã hủy hoặc hết hạn. Vui lòng đặt đơn mới',
        );
      const previous = order.paymentAttempts[0];
      if (previous && (!previous.resultCode || previous.resultCode === '9000'))
        return previous;
      return tx.paymentAttempt.create({
        data: {
          orderId,
          providerOrderId: `${orderId}-${randomUUID().slice(0, 8)}`,
          requestId: randomUUID(),
          amount: order.totalAmount,
        },
      });
    });
    if (attempt.payUrl) return { payUrl: attempt.payUrl };
    // Reuse both providerOrderId and requestId after network uncertainty.
    const response = await this.momoService.createPayment(
      attempt.providerOrderId,
      Number(attempt.amount),
      `Thanh toan don ${orderId}`,
      attempt.requestId,
    );
    if (response.resultCode !== 0 || !response.payUrl) {
      // Duplicate request may mean an earlier create succeeded; don't make a new charge identity.
      if (response.resultCode !== 40)
        await this.prisma.paymentAttempt.update({
          where: { id: attempt.id },
          data: { resultCode: String(response.resultCode) },
        });
      throw new BadRequestException(
        response.message ?? 'Không thể tạo giao dịch MoMo. Vui lòng thử lại',
      );
    }
    await this.prisma.paymentAttempt.update({
      where: { id: attempt.id },
      data: { payUrl: response.payUrl },
    });
    return { payUrl: response.payUrl };
  }
  async confirmCallback(dto: MomoCallbackDto) {
    if (!this.momoService.verifyCallbackSignature(dto))
      throw new ForbiddenException('Chữ ký hoặc đối tác không hợp lệ');
    await this.orders.expireUnpaid();
    return transact(this.prisma, async (tx) => {
      let attempt = await tx.paymentAttempt.findUnique({
        where: { providerOrderId: dto.orderId },
      });
      // Older checkouts created before the upgrade may still send their original order id.
      const order = await tx.order.findUnique({
        where: { id: attempt?.orderId ?? dto.orderId },
        include: { payment: true, shopOrders: true },
      });
      if (!order || order.paymentMethod !== 'MOMO')
        throw new NotFoundException('Không tìm thấy giao dịch MoMo');
      if (attempt && dto.requestId !== attempt.requestId)
        throw new BadRequestException('Mã yêu cầu không khớp');
      if (
        !/^\d+$/.test(dto.amount) ||
        Number(dto.amount) !== Number(attempt?.amount ?? order.totalAmount)
      )
        throw new BadRequestException('Số tiền thanh toán không khớp');
      const success = dto.resultCode === '0';
      if (attempt?.resultCode === '0')
        return {
          success: true,
          orderId: order.id,
          message: 'Đã ghi nhận thanh toán',
        };
      if (
        !attempt &&
        order.payment?.momoTransId === dto.transId &&
        order.paymentStatus !== 'PENDING'
      )
        return { success: true, orderId: order.id, message: 'Đã ghi nhận' };
      if (success && !dto.transId)
        throw new BadRequestException('Thiếu mã giao dịch');
      if (!attempt)
        attempt = await tx.paymentAttempt.create({
          data: {
            orderId: order.id,
            providerOrderId: dto.orderId,
            requestId: dto.requestId,
            amount: order.totalAmount,
          },
        });
      if (attempt)
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            resultCode: dto.resultCode,
            ...(success ? { transactionId: dto.transId } : {}),
          },
        });
      if (success) {
        const alreadyCaptured = order.shopOrders.some(
          (s) => Number(s.paidAmount) > 0,
        );
        if (alreadyCaptured) {
          await tx.refund.create({
            data: {
              orderId: order.id,
              amount: dto.amount,
              reason: `Thanh toán trùng giao dịch ${dto.transId}`,
            },
          });
        } else {
          for (const so of order.shopOrders) {
            await tx.shopOrder.update({
              where: { id: so.id },
              data: { paidAmount: so.totalAmount },
            });
            if (['CANCELLED', 'RETURNED'].includes(so.status))
              await requestRefund(
                tx,
                so.id,
                'Thanh toán đến sau khi đơn đã hủy/trả hàng',
              );
          }
          await tx.payment.update({
            where: { orderId: order.id },
            data: { momoTransId: dto.transId, paidAt: new Date() },
          });
        }
        await syncPayment(tx, order.id);
      } else if (
        dto.resultCode !== '9000' &&
        !order.shopOrders.some((s) => Number(s.paidAmount) > 0)
      ) {
        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'FAILED' },
        });
        await tx.payment.update({
          where: { orderId: order.id },
          data: { status: 'FAILED' },
        });
      }
      return {
        success:
          success || order.shopOrders.some((s) => Number(s.paidAmount) > 0),
        orderId: order.id,
        message: dto.message,
      };
    });
  }
  async getStatus(customerId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId },
      include: { payment: true },
    });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    return { paymentStatus: order.paymentStatus, payment: order.payment };
  }
}
