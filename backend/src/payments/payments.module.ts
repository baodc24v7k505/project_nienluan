import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { MomoService } from './momo.service';
import { ZaloPayService } from './zalopay.service';
import { OrdersModule } from '../orders/orders.module';
import { WalletModule } from '../wallet/wallet.module';

@Module({
  imports: [OrdersModule, WalletModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, MomoService, ZaloPayService],
})
export class PaymentsModule {}
