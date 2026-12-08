import type { AuthUser } from '@app/common';
import { CurrentUser, Public } from '@app/common';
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
import { ApiTags } from '@nestjs/swagger';
import type { PayOsWebhookBody } from './payos.client';
import { VnpayReturnDto } from './dto/vnpay-return.dto';
import {
  PaymentsService,
  VnpayIpnResponse,
  VnpayReturnResponse,
} from './payments.service';

@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Cổng thanh toán hiện tại: payos | vnpay | mock | disabled. */
  @Public()
  @Get('payments/config')
  config(): { mode: string } {
    return { mode: this.payments.mode };
  }

  /** Webhook PayOS (khai báo URL này trong my.payos.vn). Kiểm chữ ký bằng PAYOS_CHECKSUM_KEY. */
  @Public()
  @Post('webhooks/payos')
  @HttpCode(200)
  webhook(@Body() body: PayOsWebhookBody) {
    return this.payments.handleWebhook(body);
  }

  /**
   * IPN VNPay: khai báo URL này trong trang quản trị merchant VNPay (cần URL công khai, ví dụ qua ngrok).
   * Luôn HTTP 200, kết quả nằm trong RspCode.
   */
  @Public()
  @Get('webhooks/vnpay')
  vnpayIpn(@Query() query: Record<string, unknown>): Promise<VnpayIpnResponse> {
    return this.payments.handleVnpayIpn(query);
  }

  /** Người mua quay về từ VNPay: web gửi nguyên các tham số vnp_* để xác nhận. */
  @Post('payments/vnpay/return')
  @HttpCode(200)
  vnpayReturn(
    @CurrentUser() user: AuthUser,
    @Body() body: VnpayReturnDto,
  ): Promise<VnpayReturnResponse> {
    return this.payments.handleVnpayReturn(user, body.params);
  }

  /** Giả lập cho hóa đơn: người trả bấm "Đã thanh toán". */
  @Post('payments/mock/invoices/:invoiceId/pay')
  @HttpCode(204)
  async mockPayInvoice(
    @CurrentUser() user: AuthUser,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
  ): Promise<void> {
    await this.payments.mockPayInvoice(user, invoiceId);
  }

  /** Giả lập: người mua bấm "Đã thanh toán" (chỉ khi chưa có khóa PayOS). */
  @Post('payments/mock/:orderId/pay')
  @HttpCode(204)
  async mockPay(
    @CurrentUser() user: AuthUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<void> {
    await this.payments.mockPay(user, orderId);
  }
}
