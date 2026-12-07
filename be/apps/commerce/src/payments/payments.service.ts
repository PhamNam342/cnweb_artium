import type { AuthUser } from '@app/common';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { Order, OrderItem, OrderStatus } from '../orders/order.entities';
import { OrderLifecycleService } from '../orders/order-lifecycle.service';
import type { PaymentMode } from '../orders/order.mapper';
import {
  Payment,
  PaymentProvider,
  PaymentStatus,
  PaymentWebhookEvent,
  WebhookStatus,
} from './payment.entities';
import { PayOsClient, PayOsWebhookBody } from './payos.client';
import { VnpayClient, VnpayResult } from './vnpay.client';

/** Phản hồi IPN theo quy định VNPay. */
export interface VnpayIpnResponse {
  RspCode: '00' | '01' | '02' | '04' | '97' | '99';
  Message: string;
}

/** Kết quả trả cho trang web khi người mua quay về từ VNPay. */
export interface VnpayReturnResponse {
  orderId: string;
  success: boolean;
  message: string;
}

type VnpayOutcome =
  | { code: '97' | '01' }
  | {
      code: '00' | '02' | '04';
      orderId: string;
      buyerId: string;
      success: boolean;
      message: string;
      retry: boolean;
    };

const PROVIDERS = ['auto', 'payos', 'vnpay', 'mock'] as const;
type ProviderSetting = (typeof PROVIDERS)[number];

/**
 * Thanh toán đơn hàng qua PayOS hoặc VNPay, hoặc giả lập khi chưa có khóa (PAYMENT_MOCK_ENABLED).
 * Chọn cổng bằng PAYMENT_PROVIDER (auto: PayOS nếu đủ khóa, rồi VNPay, rồi giả lập).
 * Link thanh toán chỉ được tạo SAU KHI catalog đã giữ hàng (catalog.reservation.succeeded).
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly webOrigin: string;
  private readonly mockAllowed: boolean;
  private readonly setting: ProviderSetting;

  constructor(
    private readonly dataSource: DataSource,
    private readonly payos: PayOsClient,
    private readonly vnpay: VnpayClient,
    private readonly lifecycle: OrderLifecycleService,
    config: ConfigService,
  ) {
    this.webOrigin = config
      .get<string>('WEB_ORIGIN', 'http://localhost:5173')
      .replace(/\/$/, '');
    this.mockAllowed = config.get('PAYMENT_MOCK_ENABLED', 'true') === 'true';
    const setting = config.get<string>('PAYMENT_PROVIDER', 'auto');
    this.setting = PROVIDERS.includes(setting as ProviderSetting)
      ? (setting as ProviderSetting)
      : 'auto';
  }

  /** Cổng dùng cho các lần thanh toán MỚI. */
  get mode(): PaymentMode {
    switch (this.setting) {
      case 'payos':
        return this.payos.enabled ? 'payos' : 'disabled';
      case 'vnpay':
        return this.vnpay.enabled ? 'vnpay' : 'disabled';
      case 'mock':
        return this.mockAllowed ? 'mock' : 'disabled';
      default:
        if (this.payos.enabled) return 'payos';
        if (this.vnpay.enabled) return 'vnpay';
        return this.mockAllowed ? 'mock' : 'disabled';
    }
  }

  assertAvailable(): void {
    if (this.mode === 'disabled') {
      throw new ServiceUnavailableException(
        'Chưa cấu hình cổng thanh toán (PayOS / VNPay)',
      );
    }
  }

  /**
   * Tạo link thanh toán cho đơn đang chờ thanh toán (vừa giữ hàng xong, hoặc lần VNPay trước thất bại).
   * Lỗi PayOS => hủy đơn (nhả hàng).
   */
  async createForOrder(orderId: string): Promise<void> {
    const mode = this.mode;
    if (mode === 'disabled') return;
    const provider = mode as PaymentProvider;
    const prepared = await this.dataSource.transaction(async (m) => {
      const order = await this.lifecycle.lock(m, orderId);
      if (!order || order.status !== OrderStatus.PendingPayment) return null;
      if (order.paymentExpiresAt.getTime() <= Date.now()) return null;
      const pending = await m.exists(Payment, {
        where: { orderId, status: PaymentStatus.Pending },
      });
      if (pending) return null;
      const [{ code }] = await m.query<{ code: string }[]>(
        `SELECT nextval('payment_order_code_seq') AS code`,
      );
      const payment = m.create(Payment, {
        orderId,
        provider,
        orderCode: Number(code),
        amount: order.totalAmount,
        description: order.orderNumber.replace(/-/g, '').slice(0, 25),
        status: PaymentStatus.Pending,
        expiresAt: order.paymentExpiresAt,
      });
      await m.save(payment);
      return { order, payment };
    });
    if (!prepared) return;
    const { order, payment } = prepared;

    if (provider === PaymentProvider.Mock) {
      payment.checkoutUrl = `${this.webOrigin}/payments/mock/${order.id}`;
      await this.dataSource.getRepository(Payment).save(payment);
      return;
    }

    if (provider === PaymentProvider.Vnpay) {
      payment.checkoutUrl = this.vnpay.buildPaymentUrl({
        txnRef: String(payment.orderCode),
        amount: payment.amount,
        orderInfo: `Thanh toan don hang ${order.orderNumber}`,
        returnUrl: `${this.webOrigin}/payments/vnpay/return`,
        createdAt: new Date(),
        expiresAt: order.paymentExpiresAt,
      });
      await this.dataSource.getRepository(Payment).save(payment);
      return;
    }

    try {
      const items = await this.dataSource
        .getRepository(OrderItem)
        .find({ where: { orderId } });
      const link = await this.payos.createPaymentLink({
        orderCode: payment.orderCode,
        amount: payment.amount,
        description: payment.description,
        returnUrl: `${this.webOrigin}/orders/${order.id}?payment=return`,
        cancelUrl: `${this.webOrigin}/orders/${order.id}?payment=cancel`,
        expiredAt: Math.floor(order.paymentExpiresAt.getTime() / 1000),
        buyerName: order.shippingAddress.fullName,
        buyerPhone: order.shippingAddress.phone,
        items: items.map((i) => ({
          name: i.artworkTitle.slice(0, 100),
          quantity: i.quantity,
          price: i.unitPrice,
        })),
      });
      payment.payosPaymentLinkId = link.paymentLinkId;
      payment.checkoutUrl = link.checkoutUrl;
      payment.qrCode = link.qrCode;
      await this.dataSource.getRepository(Payment).save(payment);
    } catch (e) {
      this.logger.error(
        `Tạo link PayOS cho ${order.orderNumber} lỗi: ${(e as Error).message}`,
      );
      await this.dataSource.transaction(async (m) => {
        const o = await this.lifecycle.lock(m, orderId);
        if (o) {
          await this.lifecycle.cancel(
            m,
            o,
            'Không tạo được link thanh toán, vui lòng đặt lại',
            PaymentStatus.Failed,
          );
        }
      });
    }
  }

  /**
   * Webhook PayOS. Kiểm chữ ký, ghi log (trùng nội dung => bỏ qua), thanh toán thành công => đơn đã thanh toán.
   * Luôn trả 200 khi chữ ký đúng để PayOS không gửi lại vô hạn.
   */
  async handleWebhook(
    body: PayOsWebhookBody,
  ): Promise<{ success: true; status: WebhookStatus }> {
    const data = this.payos.verifyWebhook(body);
    const payloadHash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('hex');
    return this.dataSource.transaction(async (m) => {
      const inserted = await m.query<{ id: string }[]>(
        `INSERT INTO payment_webhook_events (provider, order_code, payload_hash, payload)
         VALUES ('payos', $1, $2, $3) ON CONFLICT (payload_hash) DO NOTHING RETURNING id`,
        [data.orderCode, payloadHash, JSON.stringify(body)],
      );
      if (!inserted.length)
        return { success: true as const, status: WebhookStatus.Ignored };
      const eventId = inserted[0].id;
      const finish = async (
        status: WebhookStatus,
        error: string | null = null,
      ) => {
        await m.update(
          PaymentWebhookEvent,
          { id: eventId },
          { status, error, processedAt: new Date() },
        );
        return { success: true as const, status };
      };

      const payment = await m.findOne(Payment, {
        where: { orderCode: data.orderCode, provider: PaymentProvider.PayOs },
        lock: { mode: 'pessimistic_write' },
      });
      if (!payment)
        return finish(
          WebhookStatus.Ignored,
          'Không có thanh toán với orderCode này',
        );
      if (data.code !== '00')
        return finish(WebhookStatus.Ignored, `Mã ${data.code}: ${data.desc}`);
      if (data.amount < payment.amount) {
        return finish(
          WebhookStatus.Failed,
          `Số tiền ${data.amount} nhỏ hơn ${payment.amount}`,
        );
      }
      const r = await this.lifecycle.markPaid(
        m,
        payment,
        data.reference,
        parsePayOsTime(data.transactionDateTime),
      );
      return r === 'needs_refund'
        ? finish(
            WebhookStatus.Failed,
            'Đơn đã hủy khi tiền về — cần hoàn tiền thủ công',
          )
        : finish(WebhookStatus.Processed);
    });
  }

  /**
   * Hỏi PayOS trạng thái link (khi người mua quay về từ trang PayOS). Cần khi webhook
   * không tới được máy chạy local. Đã trả => đánh dấu thanh toán; đã hủy / hết hạn => hủy đơn.
   */
  async refresh(user: AuthUser, orderId: string): Promise<void> {
    const order = await this.ownOrder(user, orderId);
    if (order.status !== OrderStatus.PendingPayment || !this.payos.enabled)
      return;
    const payment = await this.dataSource.getRepository(Payment).findOne({
      where: {
        orderId,
        status: PaymentStatus.Pending,
        provider: PaymentProvider.PayOs,
      },
    });
    if (!payment) return;
    const info = await this.payos.getPaymentLink(payment.orderCode);
    if (info.status === 'PAID' && info.amountPaid >= payment.amount) {
      await this.dataSource.transaction(async (m) => {
        const p = await m.findOne(Payment, {
          where: { id: payment.id },
          lock: { mode: 'pessimistic_write' },
        });
        const t = info.transactions[0];
        if (p) {
          await this.lifecycle.markPaid(
            m,
            p,
            t?.reference ?? null,
            t ? parsePayOsTime(t.transactionDateTime) : new Date(),
          );
        }
      });
    } else if (info.status === 'CANCELLED' || info.status === 'EXPIRED') {
      await this.dataSource.transaction(async (m) => {
        const o = await this.lifecycle.lock(m, orderId);
        if (o) {
          await this.lifecycle.cancel(
            m,
            o,
            info.status === 'EXPIRED'
              ? 'Hết hạn thanh toán'
              : 'Người mua hủy thanh toán',
            info.status === 'EXPIRED'
              ? PaymentStatus.Expired
              : PaymentStatus.Cancelled,
          );
        }
      });
    }
  }

  /** Thanh toán giả lập (lần thanh toán tạo ở chế độ mock): người mua bấm "Đã thanh toán". */
  async mockPay(user: AuthUser, orderId: string): Promise<void> {
    if (!this.mockAllowed) throw new NotFoundException();
    await this.ownOrder(user, orderId);
    await this.dataSource.transaction(async (m) => {
      const p = await m.findOne(Payment, {
        where: { orderId, status: PaymentStatus.Pending },
        lock: { mode: 'pessimistic_write' },
      });
      if (!p) throw new BadRequestException('Đơn không còn chờ thanh toán');
      // Đơn đang thanh toán qua cổng thật: không cho "giả lập".
      if (p.provider !== PaymentProvider.Mock) throw new NotFoundException();
      if (p.expiresAt.getTime() < Date.now()) {
        throw new BadRequestException('Đã hết hạn thanh toán');
      }
      await this.lifecycle.markPaid(m, p, `MOCK-${p.orderCode}`, new Date());
    });
  }

  /** Hủy link PayOS sau khi đơn đã hủy (best effort, ngoài transaction). VNPay không cần: link tự hết hạn. */
  async cancelLink(payment: Payment | null, reason: string): Promise<void> {
    if (
      payment?.provider === PaymentProvider.PayOs &&
      this.payos.enabled &&
      payment.payosPaymentLinkId
    ) {
      await this.payos.cancelPaymentLink(payment.orderCode, reason);
    }
  }

  /**
   * IPN VNPay (server VNPay gọi GET kèm query đã ký). Trả mã theo quy định VNPay:
   * 00 đã ghi nhận · 01 không có giao dịch · 02 đã xử lý trước đó · 04 sai số tiền · 97 sai chữ ký · 99 lỗi khác.
   */
  async handleVnpayIpn(
    query: Record<string, unknown>,
  ): Promise<VnpayIpnResponse> {
    try {
      const r = await this.applyVnpay(query);
      switch (r.code) {
        case '97':
          return { RspCode: '97', Message: 'Invalid signature' };
        case '01':
          return { RspCode: '01', Message: 'Order not found' };
        case '04':
          return { RspCode: '04', Message: 'Invalid amount' };
        case '02':
          return { RspCode: '02', Message: 'Order already confirmed' };
        default:
          return { RspCode: '00', Message: 'Confirm Success' };
      }
    } catch (e) {
      this.logger.error(`IPN VNPay lỗi: ${(e as Error).message}`);
      return { RspCode: '99', Message: 'Unknown error' };
    }
  }

  /**
   * Người mua quay về từ VNPay (/payments/vnpay/return): web gửi nguyên query lên đây.
   * Chữ ký đúng thì xử lý y như IPN — cần khi chạy local, IPN của VNPay không tới được máy.
   */
  async handleVnpayReturn(
    user: AuthUser,
    query: Record<string, unknown>,
  ): Promise<VnpayReturnResponse> {
    const verified = this.vnpay.verify(query);
    if (!verified) throw new BadRequestException('Chữ ký VNPay không hợp lệ');
    const payment = await this.findVnpayPayment(
      this.dataSource.manager,
      verified,
    );
    if (!payment?.orderId)
      throw new NotFoundException('Không tìm thấy giao dịch');
    await this.ownOrder(user, payment.orderId);
    const r = await this.applyVnpay(query);
    if (!('orderId' in r))
      throw new NotFoundException('Không tìm thấy giao dịch');
    return { orderId: r.orderId, success: r.success, message: r.message };
  }

  /** Xử lý kết quả VNPay (dùng chung cho IPN và return), an toàn khi gọi nhiều lần. */
  private async applyVnpay(
    query: Record<string, unknown>,
  ): Promise<VnpayOutcome> {
    const v = this.vnpay.verify(query);
    if (!v) return { code: '97' };
    const outcome = await this.dataSource.transaction(
      async (m): Promise<VnpayOutcome> => {
        await this.logVnpayEvent(m, v, query);
        const found = await this.findVnpayPayment(m, v);
        if (!found?.orderId) return { code: '01' };
        const order = await this.lifecycle.lock(m, found.orderId);
        const payment = await m.findOne(Payment, {
          where: { id: found.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!order || !payment) return { code: '01' };
        const base = { orderId: order.id, buyerId: order.buyerId };

        if (v.amount !== payment.amount) {
          return {
            ...base,
            code: '04',
            success: false,
            message: 'Số tiền thanh toán không khớp đơn hàng',
            retry: false,
          };
        }
        if (payment.status !== PaymentStatus.Pending) {
          const paid = payment.status === PaymentStatus.Paid;
          return {
            ...base,
            code: '02',
            success: paid,
            message: paid
              ? 'Đơn đã được thanh toán'
              : (order.cancelReason ?? v.message),
            retry: false,
          };
        }
        if (v.success) {
          const r = await this.lifecycle.markPaid(
            m,
            payment,
            v.transactionNo,
            v.payDate ?? new Date(),
          );
          return {
            ...base,
            code: '00',
            success: r !== 'needs_refund',
            message:
              r === 'needs_refund'
                ? 'Đơn đã hủy trước khi tiền về — liên hệ Artium để được hoàn tiền'
                : 'Thanh toán thành công',
            retry: false,
          };
        }
        // Người mua hủy / hết hạn => hủy đơn, nhả hàng. Lỗi khác (sai OTP, thiếu số dư...) => cho thanh toán lại.
        if (v.responseCode === '24' || v.responseCode === '11') {
          await this.lifecycle.cancel(
            m,
            order,
            v.message,
            v.responseCode === '11'
              ? PaymentStatus.Expired
              : PaymentStatus.Cancelled,
          );
          return {
            ...base,
            code: '00',
            success: false,
            message: v.message,
            retry: false,
          };
        }
        payment.status = PaymentStatus.Failed;
        payment.transactionReference = v.transactionNo;
        await m.save(payment);
        return {
          ...base,
          code: '00',
          success: false,
          message: `${v.message}. Bạn có thể thanh toán lại.`,
          retry: true,
        };
      },
    );
    if ('retry' in outcome && outcome.retry) {
      await this.createForOrder(outcome.orderId);
    }
    return outcome;
  }

  private findVnpayPayment(
    m: EntityManager,
    v: VnpayResult,
  ): Promise<Payment | null> {
    if (!/^\d{1,18}$/.test(v.txnRef)) return Promise.resolve(null);
    return m.findOne(Payment, {
      where: { orderCode: Number(v.txnRef), provider: PaymentProvider.Vnpay },
    });
  }

  /** Ghi log thông báo VNPay (trùng nội dung => bỏ qua). Trạng thái thanh toán mới là chốt chống xử lý trùng. */
  private async logVnpayEvent(
    m: EntityManager,
    v: VnpayResult,
    query: Record<string, unknown>,
  ): Promise<void> {
    if (!/^\d{1,18}$/.test(v.txnRef)) return;
    const payload = Object.fromEntries(
      Object.entries(query)
        .filter(([k]) => k.startsWith('vnp_'))
        .sort(([a], [b]) => a.localeCompare(b)),
    );
    const hash = createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');
    await m.query(
      `INSERT INTO payment_webhook_events (provider, order_code, payload_hash, payload, error)
       VALUES ('vnpay', $1, $2, $3, $4) ON CONFLICT (payload_hash) DO NOTHING`,
      [v.txnRef, hash, JSON.stringify(payload), v.success ? null : v.message],
    );
  }

  private async ownOrder(user: AuthUser, orderId: string): Promise<Order> {
    const order = await this.dataSource
      .getRepository(Order)
      .findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
    if (order.buyerId !== user.id)
      throw new ForbiddenException('Không phải đơn của bạn');
    return order;
  }
}

/** PayOS gửi "2026-12-07 15:30:00" (giờ Việt Nam). */
export function parsePayOsTime(s: string | undefined): Date {
  if (!s) return new Date();
  const d = new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}+07:00`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
