import {
  CommerceEvents,
  EventEnvelope,
  OrderCancelledPayload,
  OrderPaidPayload,
  OrderRefundedPayload,
  SellerOrderDeliveredPayload,
  SellerOrderShipmentPayload,
} from '@app/contracts';
import { InboxService } from '@app/database';
import { RabbitMqService } from '@app/messaging';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager, In } from 'typeorm';
import { ArtworkSummary } from '../summaries/artwork-summary.entity';
import { NotificationTypes } from './notification.entity';
import { NotificationsService } from './notifications.service';

export const COMMERCE_NOTIFICATIONS_QUEUE = 'social.commerce-notifications';
const CONSUMER = 'social.commerce-notifications';

const ROUTING_KEYS = [
  CommerceEvents.OrderPaid,
  CommerceEvents.OrderCancelled,
  CommerceEvents.OrderRefunded,
  CommerceEvents.SellerOrderShipped,
  CommerceEvents.SellerOrderDelivered,
];

/**
 * Nghe event từ commerce để tạo thông báo trạng thái đơn hàng trong ứng dụng.
 * Idempotent nhờ inbox (InboxService.processOnce).
 */
@Injectable()
export class CommerceNotificationsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CommerceNotificationsConsumer.name);

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly inbox: InboxService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('EVENT_CONSUMERS_ENABLED', 'true') !== 'true') return;
    await this.rabbit.subscribe({
      queue: COMMERCE_NOTIFICATIONS_QUEUE,
      routingKeys: ROUTING_KEYS,
      prefetch: 10,
      handler: async (envelope) => {
        await this.handle(envelope);
      },
    });
  }

  async handle(envelope: EventEnvelope): Promise<boolean> {
    if (!(ROUTING_KEYS as string[]).includes(envelope.type)) return false;
    const done = await this.inbox.processOnce(envelope.id, CONSUMER, (m) =>
      this.apply(m, envelope),
    );
    if (done) this.logger.log(`Xử lý thông báo sự kiện ${envelope.type}`);
    return done;
  }

  private async apply(
    m: EntityManager,
    envelope: EventEnvelope,
  ): Promise<void> {
    if (envelope.type === CommerceEvents.OrderPaid) {
      await this.onOrderPaid(m, envelope.payload as OrderPaidPayload);
      return;
    }
    if (envelope.type === CommerceEvents.OrderCancelled) {
      await this.onOrderCancelled(m, envelope.payload as OrderCancelledPayload);
      return;
    }
    if (envelope.type === CommerceEvents.OrderRefunded) {
      await this.onOrderRefunded(m, envelope.payload as OrderRefundedPayload);
      return;
    }
    if (envelope.type === CommerceEvents.SellerOrderShipped) {
      await this.onOrderShipped(
        m,
        envelope.payload as SellerOrderShipmentPayload,
      );
      return;
    }
    if (envelope.type === CommerceEvents.SellerOrderDelivered) {
      await this.onOrderDelivered(
        m,
        envelope.payload as SellerOrderDeliveredPayload,
      );
    }
  }

  private async onOrderCancelled(
    m: EntityManager,
    p: OrderCancelledPayload,
  ): Promise<void> {
    await this.notifications.create(m, {
      userId: p.buyerId,
      type: NotificationTypes.OrderCancelled,
      targetType: 'order',
      targetId: p.orderId,
      title: `Đơn hàng #${p.orderNumber} đã bị hủy`,
      body: p.reason,
      data: { orderId: p.orderId, orderNumber: p.orderNumber },
    });
  }

  private async onOrderRefunded(
    m: EntityManager,
    p: OrderRefundedPayload,
  ): Promise<void> {
    await this.notifications.create(m, {
      userId: p.buyerId,
      type: NotificationTypes.OrderRefunded,
      targetType: 'order',
      targetId: p.orderId,
      title: `Đơn hàng #${p.orderNumber} đã được hoàn tiền`,
      body: `Số tiền hoàn: ${p.amount.toLocaleString('vi-VN')} ₫`,
      data: {
        orderId: p.orderId,
        orderNumber: p.orderNumber,
        amount: p.amount,
      },
    });
  }

  private async onOrderDelivered(
    m: EntityManager,
    p: SellerOrderDeliveredPayload,
  ): Promise<void> {
    if (p.confirmedById === p.sellerId) {
      await this.notifications.create(m, {
        userId: p.buyerId,
        actorId: p.sellerId,
        type: p.orderCompleted
          ? NotificationTypes.OrderCompleted
          : NotificationTypes.BuyerOrderDelivered,
        targetType: 'order',
        targetId: p.orderId,
        title: p.orderCompleted
          ? `Đơn hàng #${p.orderNumber} đã hoàn tất`
          : `Nghệ sĩ đã xác nhận giao đơn hàng #${p.orderNumber}`,
        body:
          p.carrier || p.trackingNumber
            ? [p.carrier, p.trackingNumber].filter(Boolean).join(' · ')
            : null,
        data: {
          orderId: p.orderId,
          sellerOrderId: p.sellerOrderId,
          orderNumber: p.orderNumber,
        },
      });
      if (p.orderCompleted) {
        await this.notifications.create(m, {
          userId: p.sellerId,
          type: NotificationTypes.SellerOrderCompleted,
          targetType: 'order',
          targetId: p.orderId,
          title: `Đơn hàng #${p.orderNumber} đã hoàn tất`,
          body: 'Bạn đã xác nhận giao phần hàng cuối cùng của đơn.',
          data: {
            orderId: p.orderId,
            sellerOrderId: p.sellerOrderId,
            orderNumber: p.orderNumber,
          },
        });
      }
      return;
    }

    if (p.confirmedById === p.buyerId) {
      const buyer = await this.notifications.actorSummary(m, p.buyerId);
      await this.notifications.create(m, {
        userId: p.sellerId,
        actorId: p.buyerId,
        type: p.orderCompleted
          ? NotificationTypes.SellerOrderCompleted
          : NotificationTypes.SellerOrderDelivered,
        targetType: 'order',
        targetId: p.orderId,
        title: p.orderCompleted
          ? `${buyer.fullName} đã nhận đơn #${p.orderNumber}; đơn hàng hoàn tất`
          : `${buyer.fullName} đã xác nhận nhận đơn #${p.orderNumber}`,
        data: {
          orderId: p.orderId,
          sellerOrderId: p.sellerOrderId,
          orderNumber: p.orderNumber,
        },
      });
    }
  }

  private async onOrderPaid(
    m: EntityManager,
    p: OrderPaidPayload,
  ): Promise<void> {
    for (const item of p.items) {
      await m.query(
        `INSERT INTO conversation_purchase_summaries
           (order_id, artwork_id, buyer_id, seller_id, purchased_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (order_id, artwork_id) DO NOTHING`,
        [p.orderId, item.artworkId, p.buyerId, item.sellerId, p.paidAt],
      );
    }
    await this.notifications.create(m, {
      userId: p.buyerId,
      type: NotificationTypes.BuyerOrderConfirmed,
      targetType: 'order',
      targetId: p.orderId,
      title: `Thanh toán thành công, đơn hàng #${p.orderNumber} đã được xác nhận`,
      body: 'Nghệ sĩ sẽ chuẩn bị gửi tác phẩm cho bạn.',
      data: {
        orderId: p.orderId,
        orderNumber: p.orderNumber,
      },
    });

    const buyer = await this.notifications.actorSummary(m, p.buyerId);
    const artworkIds = [...new Set(p.items.map((i) => i.artworkId))];
    const artworks = artworkIds.length
      ? await m.findBy(ArtworkSummary, { artworkId: In(artworkIds) })
      : [];
    const titleByArtwork = new Map(artworks.map((a) => [a.artworkId, a.title]));
    const sellerIds = p.sellerIds?.length
      ? [...new Set(p.sellerIds)]
      : [...new Set(p.items.map((i) => i.sellerId))];

    for (const sellerId of sellerIds) {
      const sellerItems = p.items.filter((i) => i.sellerId === sellerId);
      const first = sellerItems[0];
      const firstTitle = first
        ? titleByArtwork.get(first.artworkId)
        : undefined;
      const body =
        firstTitle && sellerItems.length > 1
          ? `${firstTitle} và ${sellerItems.length - 1} tác phẩm khác`
          : (firstTitle ?? null);
      await this.notifications.create(m, {
        userId: sellerId,
        actorId: p.buyerId,
        type: NotificationTypes.OrderPaid,
        targetType: 'order',
        targetId: p.orderId,
        title: `${buyer.fullName} đã thanh toán đơn hàng #${p.orderNumber}`,
        body,
        data: {
          orderId: p.orderId,
          orderNumber: p.orderNumber,
          ...(first ? { artworkId: first.artworkId } : {}),
        },
      });
    }
  }

  private async onOrderShipped(
    m: EntityManager,
    p: SellerOrderShipmentPayload,
  ): Promise<void> {
    const seller = await this.notifications.actorSummary(m, p.sellerId);
    const shippingInfo = [p.carrier, p.trackingNumber]
      .filter((v): v is string => !!v?.trim())
      .join(' · ');
    await this.notifications.create(m, {
      userId: p.buyerId,
      actorId: p.sellerId,
      type: NotificationTypes.SellerOrderShipped,
      targetType: 'seller_order',
      targetId: p.sellerOrderId,
      title: `${seller.fullName} đã gửi đơn hàng #${p.orderNumber}`,
      body: shippingInfo || null,
      data: {
        orderId: p.orderId,
        sellerOrderId: p.sellerOrderId,
        orderNumber: p.orderNumber,
      },
    });
  }
}
