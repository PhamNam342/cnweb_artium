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
import { OrderResponse } from '../orders/order.mapper';
import {
  AdminCreateRefundDto,
  CompleteRefundDto,
  RefundListQueryDto,
  RejectRefundDto,
  RequestRefundDto,
} from './dto/refund.dto';
import {
  AdminRefundResponse,
  RefundAttentionItem,
  RefundsService,
} from './refunds.service';

@ApiTags('refunds')
@ApiBearerAuth()
@Controller()
export class RefundsController {
  constructor(private readonly service: RefundsService) {}

  /** Người mua yêu cầu hủy đơn đã thanh toán, chưa gửi hàng (kèm tài khoản nhận tiền hoàn). */
  @Post('orders/:id/refund')
  @HttpCode(200)
  request(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestRefundDto,
  ): Promise<OrderResponse> {
    return this.service.requestByBuyer(user, id, dto);
  }

  @Roles(UserRole.Admin)
  @Get('refunds')
  list(@Query() q: RefundListQueryDto): Promise<Page<AdminRefundResponse>> {
    return this.service.list(q);
  }

  /** Tiền đã về nhưng đơn / hóa đơn đã hủy, cần hoàn. */
  @Roles(UserRole.Admin)
  @Get('refunds/attention')
  attention(): Promise<RefundAttentionItem[]> {
    return this.service.attention();
  }

  @Roles(UserRole.Admin)
  @Post('refunds')
  create(
    @CurrentUser() admin: AuthUser,
    @Body() dto: AdminCreateRefundDto,
  ): Promise<AdminRefundResponse> {
    return this.service.adminCreate(admin, dto);
  }

  @Roles(UserRole.Admin)
  @Post('refunds/:id/complete')
  @HttpCode(200)
  complete(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteRefundDto,
  ): Promise<AdminRefundResponse> {
    return this.service.complete(admin, id, dto);
  }

  @Roles(UserRole.Admin)
  @Post('refunds/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRefundDto,
  ): Promise<AdminRefundResponse> {
    return this.service.reject(admin, id, dto);
  }
}
