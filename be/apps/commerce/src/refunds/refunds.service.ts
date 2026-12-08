import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import {
  CommerceEvents,
  OrderLinePayload,
  OrderRefundedPayload,
} from '@app/contracts';
import { OutboxService } from '@app/database';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { Invoice } from '../invoices/invoice.entities';
import { OrderLifecycleService } from '../orders/order-lifecycle.service';
import {
  Order,
  OrderStatus,
  SellerOrder,
  SellerOrderStatus,
} from '../orders/order.entities';
import { OrderResponse } from '../orders/order.mapper';
import { OrdersService } from '../orders/orders.service';
import { Payment, PaymentStatus } from '../payments/payment.entities';
import { PayoutItem } from '../payouts/payout.entities';
import {
  AdminCreateRefundDto,
  CompleteRefundDto,
  RefundListQueryDto,
  RejectRefundDto,
  RequestRefundDto,
} from './dto/refund.dto';
import { Refund, RefundAccount, RefundStatus } from './refund.entity';

export interface RefundTarget {
  type: 'order' | 'invoice';
  id: string;
  number: string;
  buyerId: string | null;
}

export interface AdminRefundResponse {
  id: string;
  status: RefundStatus;
  amount: number;
  reason: string;
  refundAccount: RefundAccount | null;
  bankTransferRef: string | null;
  rejectionReason: string | null;
  requestedBy: string | null;
  createdAt: string;
  processedAt: string | null;
  target: RefundTarget;
}

/** Tiền đã về nhưng đơn / hóa đơn đã hủy, chưa ai tạo hoàn tiền. */
export interface RefundAttentionItem {
  paymentId: string;
  amount: number;
  paidAt: string | null;
  target: RefundTarget;
  note: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Hoàn tiền (luôn hoàn TOÀN BỘ một lần thanh toán). Cổng thanh toán không tự hoàn:
 * admin chuyển khoản cho người mua rồi bấm "Đã hoàn" kèm mã giao dịch.
 * Người mua tự yêu cầu được khi đơn đã thanh toán và CHƯA phần nào được gửi đi.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly orders: OrdersService,
    private readonly lifecycle: OrderLifecycleService,
  ) {}

  async requestByBuyer(
    user: AuthUser,
    orderId: string,
    dto: RequestRefundDto,
  ): Promise<OrderResponse> {
    await this.dataSource.transaction(async (m) => {
      const order = await this.lifecycle.lock(m, orderId);
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.buyerId !== user.id)
        throw new ForbiddenException('Không phải đơn của bạn');
      if (order.status !== OrderStatus.Paid) {
        throw new BadRequestException(
          'Chỉ yêu cầu hoàn tiền được cho đơn đã thanh toán, chưa giao',
        );
      }
      const shipped = await m.exists(SellerOrder, {
        where: {
          orderId,
          status: In([SellerOrderStatus.Shipped, SellerOrderStatus.Delivered]),
        },
      });
      if (shipped) {
        throw new BadRequestException(
          'Đơn đã được gửi đi: vui lòng liên hệ nghệ sĩ hoặc hỗ trợ Artium',
        );
      }
      const payment = await this.paidPayment(m, { orderId });
      await this.assertNoRefund(m, payment.id);
      await m.save(
        m.create(Refund, {
          paymentId: payment.id,
          amount: payment.amount,
          reason: dto.reason,
          status: RefundStatus.Pending,
          requestedBy: user.id,
          refundAccount: { ...dto.account },
        }),
      );
      this.logger.log(`Yêu cầu hoàn tiền đơn ${order.orderNumber}`);
    });
    return this.orders.get(user, orderId);
  }

  async adminCreate(
    admin: AuthUser,
    dto: AdminCreateRefundDto,
  ): Promise<AdminRefundResponse> {
    if (!dto.orderId === !dto.invoiceId) {
      throw new BadRequestException('Chọn đúng một: đơn hàng hoặc hóa đơn');
    }
    const id = await this.dataSource.transaction(async (m) => {
      const payment = await this.paidPayment(m, {
        orderId: dto.orderId,
        invoiceId: dto.invoiceId,
      });
      await this.assertNoRefund(m, payment.id);
      await this.assertNotPaidOut(m, payment);
      const r = await m.save(
        m.create(Refund, {
          paymentId: payment.id,
          amount: payment.amount,
          reason: dto.reason,
          status: RefundStatus.Pending,
          requestedBy: admin.id,
          refundAccount: dto.account ? { ...dto.account } : null,
        }),
      );
      return r.id;
    });
    return this.get(id);
  }

  /** Admin đã chuyển khoản hoàn tiền. Đơn => "Đã hoàn tiền", trả lại kho phần chưa gửi. */
  async complete(
    admin: AuthUser,
    id: string,
    dto: CompleteRefundDto,
  ): Promise<AdminRefundResponse> {
    await this.dataSource.transaction(async (m) => {
      const r = await this.lockPending(m, id);
      const payment = await m.findOneByOrFail(Payment, { id: r.paymentId });
      await this.assertNotPaidOut(m, payment);
      r.status = RefundStatus.Completed;
      r.bankTransferRef = dto.bankTransferRef;
      r.processedBy = admin.id;
      r.processedAt = new Date();
      await m.save(r);
      if (payment.orderId) await this.refundOrder(m, payment.orderId, r);
    });
    return this.get(id);
  }

  async reject(
    admin: AuthUser,
    id: string,
    dto: RejectRefundDto,
  ): Promise<AdminRefundResponse> {
    await this.dataSource.transaction(async (m) => {
      const r = await this.lockPending(m, id);
      r.status = RefundStatus.Rejected;
      r.rejectionReason = dto.reason;
      r.processedBy = admin.id;
      r.processedAt = new Date();
      await m.save(r);
    });
    return this.get(id);
  }

  async list(q: RefundListQueryDto): Promise<Page<AdminRefundResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(Refund)
      .findAndCount({
        where: q.status ? { status: q.status as RefundStatus } : {},
        order: { createdAt: 'DESC' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      });
    return toPage(await this.responses(rows), total, q);
  }

  async get(id: string): Promise<AdminRefundResponse> {
    const r = await this.dataSource
      .getRepository(Refund)
      .findOne({ where: { id } });
    if (!r) throw new NotFoundException('Không tìm thấy yêu cầu hoàn tiền');
    const [res] = await this.responses([r]);
    return res;
  }

  /** Thanh toán thành công nhưng đơn / hóa đơn đã hủy (tiền về muộn), chưa có hoàn tiền. */
  async attention(): Promise<RefundAttentionItem[]> {
    const rows = await this.dataSource.query<
      {
        id: string;
        amount: string;
        paid_at: Date | null;
        order_id: string | null;
        invoice_id: string | null;
      }[]
    >(
      `SELECT p.id, p.amount, p.paid_at, p.order_id, p.invoice_id
         FROM payments p
         LEFT JOIN orders o ON o.id = p.order_id
         LEFT JOIN invoices i ON i.id = p.invoice_id
        WHERE p.status = 'paid'
          AND (o.status = 'cancelled' OR i.status = 'cancelled'
               OR (i.status = 'paid' AND p.paid_at IS DISTINCT FROM i.paid_at))
          AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id)
        ORDER BY p.paid_at DESC
        LIMIT 100`,
    );
    const targets = await this.targets(
      rows.map((r) => ({ orderId: r.order_id, invoiceId: r.invoice_id })),
    );
    return rows.map((r) => ({
      paymentId: r.id,
      amount: Number(r.amount),
      paidAt: iso(r.paid_at),
      target: targets.get(r.order_id ?? r.invoice_id!)!,
      note: r.order_id
        ? 'Tiền về khi đơn đã hủy'
        : 'Tiền về khi hóa đơn đã hủy hoặc đã được trả bằng lần khác',
    }));
  }

  // ---------------------------------------------------------------

  private async refundOrder(
    m: EntityManager,
    orderId: string,
    r: Refund,
  ): Promise<void> {
    const order = await this.lifecycle.lock(m, orderId);
    if (
      !order ||
      (order.status !== OrderStatus.Paid &&
        order.status !== OrderStatus.Completed)
    ) {
      return;
    }
    order.status = OrderStatus.Refunded;
    await m.save(order);
    const notShipped = await m.find(SellerOrder, {
      where: { orderId, status: SellerOrderStatus.Confirmed },
    });
    await m.update(
      SellerOrder,
      { orderId, status: SellerOrderStatus.Confirmed },
      { status: SellerOrderStatus.Cancelled },
    );
    const keep = new Set(notShipped.map((s) => s.sellerId));
    const restockItems: OrderLinePayload[] = (
      await this.lifecycle.lines(m, orderId)
    ).filter((l) => keep.has(l.sellerId));
    const payload: OrderRefundedPayload = {
      orderId,
      orderNumber: order.orderNumber,
      buyerId: order.buyerId,
      amount: r.amount,
      restockItems,
    };
    await this.outbox.enqueue(m, {
      aggregateType: 'Order',
      aggregateId: orderId,
      type: CommerceEvents.OrderRefunded,
      payload,
    });
    this.logger.log(`Đã hoàn tiền đơn ${order.orderNumber}`);
  }

  private async paidPayment(
    m: EntityManager,
    t: { orderId?: string; invoiceId?: string },
  ): Promise<Payment> {
    const p = await m.findOne(Payment, {
      where: {
        ...(t.orderId ? { orderId: t.orderId } : { invoiceId: t.invoiceId }),
        status: PaymentStatus.Paid,
      },
      order: { paidAt: 'DESC' },
    });
    if (!p) {
      throw new BadRequestException(
        t.orderId
          ? 'Đơn chưa có thanh toán thành công'
          : 'Hóa đơn chưa có thanh toán thành công',
      );
    }
    return p;
  }

  private async assertNoRefund(m: EntityManager, paymentId: string) {
    const existing = await m.findOne(Refund, {
      where: {
        paymentId,
        status: In([RefundStatus.Pending, RefundStatus.Completed]),
      },
    });
    if (existing?.status === RefundStatus.Pending)
      throw new ConflictException('Đã có yêu cầu hoàn tiền đang chờ xử lý');
    if (existing) throw new ConflictException('Khoản này đã được hoàn tiền');
  }

  /** Tiền đã chi cho nghệ sĩ thì không hoàn qua hệ thống được (phải thu hồi thủ công trước). */
  private async assertNotPaidOut(m: EntityManager, p: Payment) {
    const paidOut = p.orderId
      ? await m
          .getRepository(PayoutItem)
          .createQueryBuilder('pi')
          .innerJoin(SellerOrder, 's', 's.id = pi.seller_order_id')
          .where('s.order_id = :id', { id: p.orderId })
          .getExists()
      : await m.exists(PayoutItem, { where: { invoiceId: p.invoiceId! } });
    if (paidOut) {
      throw new ConflictException(
        'Tiền của khoản này đã nằm trong đợt chi trả cho nghệ sĩ — cần xử lý thủ công',
      );
    }
  }

  private async lockPending(m: EntityManager, id: string): Promise<Refund> {
    const r = await m.findOne(Refund, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!r) throw new NotFoundException('Không tìm thấy yêu cầu hoàn tiền');
    if (r.status !== RefundStatus.Pending)
      throw new BadRequestException('Yêu cầu đã được xử lý');
    return r;
  }

  private async targets(
    keys: { orderId: string | null; invoiceId: string | null }[],
  ): Promise<Map<string, RefundTarget>> {
    const orderIds = keys.flatMap((k) => (k.orderId ? [k.orderId] : []));
    const invoiceIds = keys.flatMap((k) => (k.invoiceId ? [k.invoiceId] : []));
    const [orders, invoices] = await Promise.all([
      orderIds.length
        ? this.dataSource.getRepository(Order).findBy({ id: In(orderIds) })
        : [],
      invoiceIds.length
        ? this.dataSource.getRepository(Invoice).findBy({ id: In(invoiceIds) })
        : [],
    ]);
    const map = new Map<string, RefundTarget>();
    for (const o of orders)
      map.set(o.id, {
        type: 'order',
        id: o.id,
        number: o.orderNumber,
        buyerId: o.buyerId,
      });
    for (const i of invoices)
      map.set(i.id, {
        type: 'invoice',
        id: i.id,
        number: i.invoiceNumber,
        buyerId: i.buyerId,
      });
    return map;
  }

  private async responses(rows: Refund[]): Promise<AdminRefundResponse[]> {
    if (!rows.length) return [];
    const payments = await this.dataSource
      .getRepository(Payment)
      .findBy({ id: In(rows.map((r) => r.paymentId)) });
    const targets = await this.targets(
      payments.map((p) => ({ orderId: p.orderId, invoiceId: p.invoiceId })),
    );
    return rows.map((r) => {
      const p = payments.find((x) => x.id === r.paymentId)!;
      return {
        id: r.id,
        status: r.status,
        amount: r.amount,
        reason: r.reason,
        refundAccount: r.refundAccount,
        bankTransferRef: r.bankTransferRef,
        rejectionReason: r.rejectionReason,
        requestedBy: r.requestedBy,
        createdAt: r.createdAt.toISOString(),
        processedAt: iso(r.processedAt),
        target: targets.get(p.orderId ?? p.invoiceId!)!,
      };
    });
  }
}
