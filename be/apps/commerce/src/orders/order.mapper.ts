import { Injectable } from '@nestjs/common';
import { Refund, RefundStatus } from '../refunds/refund.entity';
import { EntityManager, In } from 'typeorm';
import { UNKNOWN_SELLER, SellerRef } from '../cart/cart.service';
import { SellerSummary } from '../catalog/catalog-projection.entities';
import {
  Payment,
  PaymentProvider,
  PaymentStatus,
} from '../payments/payment.entities';
import {
  Order,
  OrderItem,
  OrderStatus,
  SellerOrder,
  SellerOrderStatus,
  ShippingAddress,
} from './order.entities';

export type PaymentMode = 'payos' | 'vnpay' | 'mock' | 'disabled';

/** Giai đoạn hiển thị cho người mua. */
export type OrderStage =
  | 'reserving'
  | 'awaiting_payment'
  | 'paid'
  | 'completed'
  | 'cancelled'
  | 'refunded';

export interface OrderItemResponse {
  artworkId: string;
  title: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface SellerOrderResponse {
  id: string;
  orderId: string;
  orderNumber: string;
  seller: SellerRef;
  status: SellerOrderStatus;
  subtotalAmount: number;
  shippingAmount: number;
  platformFeeAmount: number;
  sellerNetAmount: number;
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  paidAt: string | null;
  items: OrderItemResponse[];
  /** Chỉ có khi nghệ sĩ xem (để giao hàng). */
  shippingAddress?: ShippingAddress;
  buyerNote?: string | null;
}

export interface PaymentResponse {
  /** Cổng của lần thanh toán này. */
  mode: PaymentProvider;
  status: PaymentStatus;
  amount: number;
  checkoutUrl: string | null;
  qrCode: string | null;
  orderCode: number;
  expiresAt: string;
  paidAt: string | null;
}

/** Yêu cầu hoàn tiền gần nhất của đơn. */
export interface RefundSummary {
  id: string;
  status: RefundStatus;
  amount: number;
  reason: string;
  rejectionReason: string | null;
  bankTransferRef: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface OrderResponse {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  stage: OrderStage;
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  totalAmount: number;
  promotionCode: string | null;
  shippingAddress: ShippingAddress;
  buyerNote: string | null;
  createdAt: string;
  paymentExpiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  itemCount: number;
  payment: PaymentResponse | null;
  refund: RefundSummary | null;
  sellerOrders: SellerOrderResponse[];
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

@Injectable()
export class OrderMapper {
  async sellers(
    m: EntityManager,
    ids: string[],
  ): Promise<Map<string, SellerRef>> {
    const rows = ids.length
      ? await m.find(SellerSummary, {
          where: { sellerId: In([...new Set(ids)]) },
        })
      : [];
    const map = new Map<string, SellerRef>();
    for (const id of ids) {
      const s = rows.find((r) => r.sellerId === id);
      map.set(id, {
        id,
        displayName: s?.displayName ?? UNKNOWN_SELLER,
        slug: s?.slug ?? null,
      });
    }
    return map;
  }

  async itemsBySellerOrder(
    m: EntityManager,
    sellerOrderIds: string[],
  ): Promise<Map<string, OrderItemResponse[]>> {
    const rows = sellerOrderIds.length
      ? await m.find(OrderItem, {
          where: { sellerOrderId: In(sellerOrderIds) },
        })
      : [];
    const map = new Map<string, OrderItemResponse[]>();
    for (const i of rows) {
      const list = map.get(i.sellerOrderId) ?? [];
      list.push({
        artworkId: i.artworkId,
        title: i.artworkTitle,
        imageUrl: i.artworkImageUrl,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        lineTotal: i.lineTotal,
      });
      map.set(i.sellerOrderId, list);
    }
    return map;
  }

  sellerOrder(
    s: SellerOrder,
    order: Pick<
      Order,
      'orderNumber' | 'paidAt' | 'shippingAddress' | 'buyerNote'
    >,
    seller: SellerRef,
    items: OrderItemResponse[],
    forSeller: boolean,
  ): SellerOrderResponse {
    return {
      id: s.id,
      orderId: s.orderId,
      orderNumber: order.orderNumber,
      seller,
      status: s.status,
      subtotalAmount: s.subtotalAmount,
      shippingAmount: s.shippingAmount,
      platformFeeAmount: s.platformFeeAmount,
      sellerNetAmount: s.sellerNetAmount,
      carrier: s.carrier,
      trackingNumber: s.trackingNumber,
      shippedAt: iso(s.shippedAt),
      deliveredAt: iso(s.deliveredAt),
      createdAt: s.createdAt.toISOString(),
      paidAt: iso(order.paidAt),
      items,
      ...(forSeller
        ? { shippingAddress: order.shippingAddress, buyerNote: order.buyerNote }
        : {}),
    };
  }

  payment(p: Payment | null): PaymentResponse | null {
    if (!p) return null;
    return {
      mode: p.provider,
      status: p.status,
      amount: p.amount,
      checkoutUrl: p.checkoutUrl,
      qrCode: p.qrCode,
      orderCode: p.orderCode,
      expiresAt: p.expiresAt.toISOString(),
      paidAt: iso(p.paidAt),
    };
  }

  async orders(m: EntityManager, orders: Order[]): Promise<OrderResponse[]> {
    if (!orders.length) return [];
    const ids = orders.map((o) => o.id);
    const [sellerOrders, payments] = await Promise.all([
      m.find(SellerOrder, {
        where: { orderId: In(ids) },
        order: { createdAt: 'ASC' },
      }),
      m.find(Payment, {
        where: { orderId: In(ids) },
        order: { createdAt: 'DESC' },
      }),
    ]);
    const [sellers, items, refunds] = await Promise.all([
      this.sellers(
        m,
        sellerOrders.map((s) => s.sellerId),
      ),
      this.itemsBySellerOrder(
        m,
        sellerOrders.map((s) => s.id),
      ),
      payments.length
        ? m.find(Refund, {
            where: { paymentId: In(payments.map((p) => p.id)) },
            order: { createdAt: 'DESC' },
          })
        : Promise.resolve([] as Refund[]),
    ]);
    return orders.map((o) => {
      const orderPaymentIds = new Set(
        payments.filter((p) => p.orderId === o.id).map((p) => p.id),
      );
      const refund = refunds.find((r) => orderPaymentIds.has(r.paymentId));
      const payment = payments.find((p) => p.orderId === o.id) ?? null;
      const subs = sellerOrders
        .filter((s) => s.orderId === o.id)
        .map((s) =>
          this.sellerOrder(
            s,
            o,
            sellers.get(s.sellerId)!,
            items.get(s.id) ?? [],
            false,
          ),
        );
      const stage: OrderStage =
        o.status === OrderStatus.PendingPayment
          ? payment?.checkoutUrl
            ? 'awaiting_payment'
            : 'reserving'
          : o.status;
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        stage,
        subtotalAmount: o.subtotalAmount,
        discountAmount: o.discountAmount,
        shippingAmount: o.shippingAmount,
        totalAmount: o.totalAmount,
        promotionCode: o.promotionCode,
        shippingAddress: o.shippingAddress,
        buyerNote: o.buyerNote,
        createdAt: o.createdAt.toISOString(),
        paymentExpiresAt: o.paymentExpiresAt.toISOString(),
        paidAt: iso(o.paidAt),
        cancelledAt: iso(o.cancelledAt),
        cancelReason: o.cancelReason,
        itemCount: subs.reduce(
          (n, s) => n + s.items.reduce((k, i) => k + i.quantity, 0),
          0,
        ),
        payment: this.payment(payment),
        refund: refund ? refundSummary(refund) : null,
        sellerOrders: subs,
      };
    });
  }
}

export function refundSummary(r: Refund): RefundSummary {
  return {
    id: r.id,
    status: r.status,
    amount: r.amount,
    reason: r.reason,
    rejectionReason: r.rejectionReason,
    bankTransferRef: r.bankTransferRef,
    createdAt: r.createdAt.toISOString(),
    processedAt: iso(r.processedAt),
  };
}
