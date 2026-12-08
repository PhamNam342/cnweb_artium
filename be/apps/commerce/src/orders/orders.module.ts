import { Module } from '@nestjs/common';
import { PromotionsModule } from '../promotions/promotions.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CartModule } from '../cart/cart.module';
import { CatalogProjectionModule } from '../catalog/catalog.module';
import { Payment, PaymentWebhookEvent } from '../payments/payment.entities';
import { PaymentsController } from '../payments/payments.controller';
import { PaymentsService } from '../payments/payments.service';
import { PayOsClient } from '../payments/payos.client';
import { VnpayClient } from '../payments/vnpay.client';
import { SellerOrdersController } from '../seller-orders/seller-orders.controller';
import { SellerOrdersService } from '../seller-orders/seller-orders.service';
import { OrderLifecycleService } from './order-lifecycle.service';
import { Order, OrderItem, SellerOrder } from './order.entities';
import { OrderMapper } from './order.mapper';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { ReservationResultsConsumer } from './reservation-results.consumer';

/** Đơn hàng + thanh toán + đơn bán (chung module vì dùng chung vòng đời đơn). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      SellerOrder,
      OrderItem,
      Payment,
      PaymentWebhookEvent,
    ]),
    CatalogProjectionModule,
    CartModule,
    PromotionsModule,
  ],
  controllers: [OrdersController, PaymentsController, SellerOrdersController],
  providers: [
    OrdersService,
    OrderLifecycleService,
    OrderMapper,
    PaymentsService,
    PayOsClient,
    VnpayClient,
    SellerOrdersService,
    ReservationResultsConsumer,
  ],
  exports: [
    OrdersService,
    OrderMapper,
    OrderLifecycleService,
    PaymentsService,
    SellerOrdersService,
    ReservationResultsConsumer,
  ],
})
export class OrdersModule {}
