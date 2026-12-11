import type { AuthUser, Page } from '@app/common';
import { CurrentUser } from '@app/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PaymentsService } from '../payments/payments.service';
import { BuyerOnly } from '../common/buyer-only.guard';
import { CreateOrderDto, OrderListQueryDto } from './dto/order.dto';
import type { OrderResponse } from './order.mapper';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
  ) {}

  /**
   * Đặt hàng: từ giỏ (bỏ trống items) hoặc "Mua ngay" (items). Trả về đơn ở stage "reserving";
   * gọi lại GET /orders/:id cho tới khi có payment.checkoutUrl (thường 1–2 giây).
   * 409 + problems[] nếu có tác phẩm không mua được.
   */
  @BuyerOnly()
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateOrderDto,
  ): Promise<OrderResponse> {
    return this.orders.create(user, dto);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() q: OrderListQueryDto,
  ): Promise<Page<OrderResponse>> {
    return this.orders.list(user, q);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderResponse> {
    return this.orders.get(user, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderResponse> {
    return this.orders.cancel(user, id);
  }

  /** Hỏi lại PayOS trạng thái thanh toán (khi quay về từ trang PayOS). */
  @Post(':id/payment/refresh')
  @HttpCode(200)
  async refresh(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderResponse> {
    await this.payments.refresh(user, id);
    return this.orders.get(user, id);
  }
}
