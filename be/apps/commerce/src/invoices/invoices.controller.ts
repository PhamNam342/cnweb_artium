import type { AuthUser, Page } from '@app/common';
import { CurrentUser, Public, Roles, UserRole } from '@app/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BuyerOnly } from '../common/buyer-only.guard';
import { InvoiceListQueryDto, SaveInvoiceDto } from './dto/invoice.dto';
import { InvoiceStatus } from './invoice.entities';
import {
  InvoiceResponse,
  InvoicesService,
  PublicInvoiceResponse,
} from './invoices.service';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly service: InvoicesService) {}

  /** Hóa đơn của nghệ sĩ; ?status=draft|sent|paid|cancelled. */
  @Roles(UserRole.Seller)
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() q: InvoiceListQueryDto,
  ): Promise<
    Page<InvoiceResponse> & { counts: Record<InvoiceStatus, number> }
  > {
    return this.service.list(user, q);
  }

  @Roles(UserRole.Seller)
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveInvoiceDto,
  ): Promise<InvoiceResponse> {
    return this.service.create(user, dto);
  }

  /** Khách xem hóa đơn qua link (không cần đăng nhập). */
  @Public()
  @Get(':id/public')
  publicView(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PublicInvoiceResponse> {
    return this.service.publicView(id);
  }

  /** Khách bấm "Thanh toán" (cần đăng nhập). */
  @BuyerOnly()
  @Post(':id/pay')
  @HttpCode(200)
  pay(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PublicInvoiceResponse> {
    return this.service.pay(user, id);
  }

  @Post(':id/payment/refresh')
  @HttpCode(200)
  refresh(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PublicInvoiceResponse> {
    return this.service.refresh(user, id);
  }

  @Roles(UserRole.Seller)
  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InvoiceResponse> {
    return this.service.get(user, id);
  }

  /** Sửa hóa đơn nháp. */
  @Roles(UserRole.Seller)
  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveInvoiceDto,
  ): Promise<InvoiceResponse> {
    return this.service.update(user, id, dto);
  }

  @Roles(UserRole.Seller)
  @Post(':id/send')
  @HttpCode(200)
  send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InvoiceResponse> {
    return this.service.send(user, id);
  }

  @Roles(UserRole.Seller)
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InvoiceResponse> {
    return this.service.cancel(user, id);
  }
}
