import type { AuthUser, Page } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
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
import type { SellerOrderResponse } from '../orders/order.mapper';
import {
  SellerOrderListQueryDto,
  ShipSellerOrderDto,
} from './dto/seller-order.dto';
import { SellerOrdersService } from './seller-orders.service';

@ApiTags('seller-orders')
@ApiBearerAuth()
@Controller('seller-orders')
export class SellerOrdersController {
  constructor(private readonly service: SellerOrdersService) {}

  /** Đơn bán (đã thanh toán) của nghệ sĩ; ?status=confirmed|shipped|delivered. */
  @Roles(UserRole.Seller)
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() q: SellerOrderListQueryDto,
  ): Promise<Page<SellerOrderResponse> & { counts: Record<string, number> }> {
    return this.service.list(user, q);
  }

  @Roles(UserRole.Seller)
  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SellerOrderResponse> {
    return this.service.get(user, id);
  }

  @Roles(UserRole.Seller)
  @Post(':id/ship')
  @HttpCode(200)
  ship(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShipSellerOrderDto,
  ): Promise<SellerOrderResponse> {
    return this.service.ship(user, id, dto);
  }

  /** Nghệ sĩ hoặc người mua xác nhận đã giao / đã nhận hàng. */
  @Post(':id/deliver')
  @HttpCode(200)
  deliver(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.deliver(user, id);
  }
}
