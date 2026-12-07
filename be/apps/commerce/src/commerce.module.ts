import {
  CommonAuthModule,
  HealthModule,
  ServiceConfigModule,
} from '@app/common';
import { DatabaseModule, OutboxModule } from '@app/database';
import { Module } from '@nestjs/common';
import { join } from 'node:path';
import { CartModule } from './cart/cart.module';
import { CatalogProjectionModule } from './catalog/catalog.module';
import { commerceEnvSchema } from './config/commerce-env';
import { OrdersModule } from './orders/orders.module';

/**
 * Commerce service: giỏ hàng, đặt hàng, thanh toán PayOS (hoặc giả lập), đơn bán của nghệ sĩ.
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
  ],
})
export class CommerceModule {}
