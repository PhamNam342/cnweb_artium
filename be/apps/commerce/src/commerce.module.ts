import {
  CommonAuthModule,
  HealthModule,
  ServiceConfigModule,
} from '@app/common';
import { DatabaseModule, OutboxModule } from '@app/database';
import { Module } from '@nestjs/common';
import { join } from 'node:path';
import { AdminModule } from './admin/admin.module';
import { CartModule } from './cart/cart.module';
import { CatalogProjectionModule } from './catalog/catalog.module';
import { commerceEnvSchema } from './config/commerce-env';
import { InvoicesModule } from './invoices/invoices.module';
import { OrdersModule } from './orders/orders.module';
import { PayoutsModule } from './payouts/payouts.module';
import { PromotionsModule } from './promotions/promotions.module';
import { RefundsModule } from './refunds/refunds.module';
import { SellerStatsModule } from './seller-stats/seller-stats.module';

/**
 * Commerce service: giỏ hàng, đặt hàng, mã giảm giá, thanh toán PayOS / VNPay (hoặc giả lập),
 * đơn bán của nghệ sĩ, hóa đơn bán nhanh, hoàn tiền, chi trả cho nghệ sĩ.
 * Luồng: POST /orders → commerce.order.created → catalog giữ hàng → catalog.reservation.succeeded
 * → tạo link thanh toán → webhook PayOS → commerce.order.paid → nghệ sĩ gửi hàng → đã giao.
 */
@Module({
  imports: [
    ServiceConfigModule.forRoot('commerce', 3003, commerceEnvSchema),
    DatabaseModule.forRoot({
      migrations: [join(__dirname, 'database/migrations/*.{ts,js}')],
    }),
    OutboxModule,
    CommonAuthModule,
    HealthModule,
    CatalogProjectionModule,
    CartModule,
    OrdersModule,
    PromotionsModule,
    InvoicesModule,
    RefundsModule,
    PayoutsModule,
    AdminModule,
    SellerStatsModule,
  ],
})
export class CommerceModule {}
