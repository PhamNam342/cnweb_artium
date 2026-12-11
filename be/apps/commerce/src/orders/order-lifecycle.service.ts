import {
  CommerceEvents,
  InvoicePaidPayload,
  OrderCancelledPayload,
  OrderLinePayload,
  OrderPaidPayload,
} from '@app/contracts';
import { OutboxService } from '@app/database';
import { Injectable, Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  Invoice,
  InvoiceItem,
  InvoiceStatus,
} from '../invoices/invoice.entities';
import { Payment, PaymentStatus } from '../payments/payment.entities';
import { PromotionsService } from '../promotions/promotions.service';
import {
  Order,
  OrderItem,
  OrderStatus,
  SellerOrder,
  SellerOrderStatus,
} from './order.entities';

/**
 * Các bước chuyển trạng thái đơn dùng chung (thanh toán xong, hủy).
 * Luôn gọi trong transaction đã khóa đơn (`lock`), và ghi event vào outbox cùng transaction.
 */
@Injectable()
export class OrderLifecycleService {
  private readonly logger = new Logger(OrderLifecycleService.name);

  constructor(
    private readonly outbox: OutboxService,
    private readonly promotions: PromotionsService,
  ) {}

  lock(m: EntityManager, id: string): Promise<Order | null> {
    return m.findOne(Order, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async lines(m: EntityManager, orderId: string): Promise<OrderLinePayload[]> {
    const items = await m
      .getRepository(OrderItem)
      .createQueryBuilder('i')
      .innerJoin(SellerOrder, 's', 's.id = i.seller_order_id')
      .select(['i.artwork_id AS "artworkId"', 's.seller_id AS "sellerId"'])
      .addSelect('i.quantity', 'quantity')
      .addSelect('i.unit_price::float8', 'unitPrice')
      .where('i.order_id = :orderId', { orderId })
      .getRawMany<OrderLinePayload>();
    return items.map((x) => ({
      ...x,
      quantity: Number(x.quantity),
      unitPrice: Number(x.unitPrice),
    }));
  }

  /**
   * Hủy đơn chờ thanh toán. paymentStatus: trạng thái gán cho payment đang chờ
   * (cancelled khi người mua hủy, expired khi quá hạn).
   * Trả về payment đang chờ (nếu có) để bên gọi hủy link PayOS sau khi commit.
   */
  async cancel(
    m: EntityManager,
    order: Order,
    reason: string,
    paymentStatus:
      | PaymentStatus.Cancelled
      | PaymentStatus.Expired
      | PaymentStatus.Failed = PaymentStatus.Cancelled,
  ): Promise<Payment | null> {
    if (order.status !== OrderStatus.PendingPayment) return null;
    order.status = OrderStatus.Cancelled;
    order.cancelledAt = new Date();
    order.cancelReason = reason.slice(0, 255);
    await m.save(order);
    await m.update(
      SellerOrder,
      { orderId: order.id },
      { status: SellerOrderStatus.Cancelled },
    );
    await this.promotions.release(m, order.id);
    const payment = await m.findOne(Payment, {
      where: { orderId: order.id, status: PaymentStatus.Pending },
    });
    if (payment) {
      payment.status = paymentStatus;
      await m.save(payment);
    }
    const payload: OrderCancelledPayload = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      buyerId: order.buyerId,
      reason: order.cancelReason,
      items: await this.lines(m, order.id),
    };
    await this.outbox.enqueue(m, {
      aggregateType: 'Order',
      aggregateId: order.id,
      type: CommerceEvents.OrderCancelled,
      payload,
    });
    this.logger.log(`Hủy đơn ${order.orderNumber}: ${reason}`);
    return payment;
  }

  /**
   * Ghi nhận đã thanh toán. Đơn đã bị hủy (quá hạn) mà tiền vẫn về => giữ trạng thái hủy,
   * trả về 'needs_refund' để ghi log đối soát (admin hoàn tiền thủ công).
   */
  async markPaid(
    m: EntityManager,
    payment: Payment,
    reference: string | null,
    paidAt: Date,
  ): Promise<'paid' | 'already_paid' | 'needs_refund'> {
    if (payment.status === PaymentStatus.Paid) return 'already_paid';
    payment.status = PaymentStatus.Paid;
    payment.paidAt = paidAt;
    payment.transactionReference = reference?.slice(0, 64) ?? null;
    await m.save(payment);
    if (payment.invoiceId) return this.invoicePaid(m, payment, paidAt);

    const order = payment.orderId ? await this.lock(m, payment.orderId) : null;
    if (!order) return 'needs_refund';
    if (order.status !== OrderStatus.PendingPayment) {
      this.logger.error(
        `Đơn ${order.orderNumber} (${order.status}) nhận tiền ${payment.amount} — cần hoàn tiền thủ công`,
      );
      return 'needs_refund';
    }
    order.status = OrderStatus.Paid;
    order.paidAt = paidAt;
    await m.save(order);
    await m.update(
      SellerOrder,
      { orderId: order.id, status: SellerOrderStatus.Pending },
      { status: SellerOrderStatus.Confirmed },
    );
    const items = await this.lines(m, order.id);
    const payload: OrderPaidPayload = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      buyerId: order.buyerId,
      totalAmount: order.totalAmount,
      paidAt: paidAt.toISOString(),
      items,
      sellerIds: [...new Set(items.map((i) => i.sellerId))],
    };
    await this.outbox.enqueue(m, {
      aggregateType: 'Order',
      aggregateId: order.id,
      type: CommerceEvents.OrderPaid,
      payload,
    });
    this.logger.log(`Đơn ${order.orderNumber} đã thanh toán`);
    return 'paid';
  }

  /** Hóa đơn đã được trả. Hóa đơn đã hủy / đã trả bằng lần khác mà tiền vẫn về => cần hoàn tiền. */
  private async invoicePaid(
    m: EntityManager,
    payment: Payment,
    paidAt: Date,
  ): Promise<'paid' | 'needs_refund'> {
    const inv = await m.findOne(Invoice, {
      where: { id: payment.invoiceId! },
      lock: { mode: 'pessimistic_write' },
    });
    if (!inv || inv.status !== InvoiceStatus.Sent) {
      this.logger.error(
        `Hóa đơn ${inv?.invoiceNumber ?? payment.invoiceId} (${inv?.status}) nhận tiền ${payment.amount} — cần hoàn tiền thủ công`,
      );
      return 'needs_refund';
    }
    inv.status = InvoiceStatus.Paid;
    inv.paidAt = paidAt;
    await m.save(inv);
    const items = await m.find(InvoiceItem, { where: { invoiceId: inv.id } });
    const payload: InvoicePaidPayload = {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      sellerId: inv.sellerId,
      buyerId: inv.buyerId,
      customerEmail: inv.customerEmail,
      customerName: inv.customerName,
      totalAmount: inv.totalAmount,
      paidAt: paidAt.toISOString(),
      items: items.flatMap((i) =>
        i.artworkId ? [{ artworkId: i.artworkId, quantity: i.quantity }] : [],
      ),
    };
    await this.outbox.enqueue(m, {
      aggregateType: 'Invoice',
      aggregateId: inv.id,
      type: CommerceEvents.InvoicePaid,
      payload,
    });
    this.logger.log(`Hóa đơn ${inv.invoiceNumber} đã thanh toán`);
    return 'paid';
  }
}
