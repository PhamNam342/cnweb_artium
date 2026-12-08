import {
  CommerceEvents,
  EventEnvelope,
  InvoicePaidPayload,
  OrderCancelledPayload,
  OrderCreatedPayload,
  OrderPaidPayload,
  OrderRefundedPayload,
} from '@app/contracts';
import { InboxService } from '@app/database';
import { RabbitMqService } from '@app/messaging';
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReservationsService } from './reservations.service';

export const ORDER_EVENTS_QUEUE = 'catalog.commerce-orders';
const CONSUMER = 'catalog.reservations';

/** Nghe event đơn hàng của commerce để giữ / chốt / nhả hàng. Kèm job nhả giữ chỗ quá hạn. */
@Injectable()
export class OrderEventsConsumer
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(OrderEventsConsumer.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly inbox: InboxService,
    private readonly config: ConfigService,
    private readonly reservations: ReservationsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('EVENT_CONSUMERS_ENABLED', 'true') !== 'true') return;
    await this.rabbit.subscribe({
      queue: ORDER_EVENTS_QUEUE,
      routingKeys: [
        CommerceEvents.OrderCreated,
        CommerceEvents.OrderPaid,
        CommerceEvents.OrderCancelled,
        CommerceEvents.OrderRefunded,
        CommerceEvents.InvoicePaid,
      ],
      prefetch: 5,
      handler: async (envelope) => {
        await this.handle(envelope);
      },
    });
    // Lưới an toàn: 5 phút sau hạn thanh toán mà commerce chưa báo hủy thì tự nhả
    this.timer = setInterval(() => {
      this.reservations
        .releaseExpired(5 * 60_000)
        .then((n) => n && this.logger.log(`Nhả ${n} giữ chỗ quá hạn`))
        .catch((e: Error) =>
          this.logger.error(`Nhả giữ chỗ quá hạn lỗi: ${e.message}`),
        );
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async handle(envelope: EventEnvelope): Promise<boolean> {
    switch (envelope.type) {
      case CommerceEvents.OrderCreated:
        return this.inbox.processOnce(envelope.id, CONSUMER, (m) =>
          this.reservations.reserve(m, envelope.payload as OrderCreatedPayload),
        );
      case CommerceEvents.OrderPaid:
        return this.inbox.processOnce(envelope.id, CONSUMER, (m) =>
          this.reservations.confirm(m, envelope.payload as OrderPaidPayload),
        );
      case CommerceEvents.OrderCancelled:
        return this.inbox.processOnce(envelope.id, CONSUMER, async (m) => {
          await this.reservations.cancel(
            m,
            envelope.payload as OrderCancelledPayload,
          );
        });
      case CommerceEvents.OrderRefunded:
        return this.inbox.processOnce(envelope.id, CONSUMER, async (m) => {
          await this.reservations.restock(
            m,
            envelope.payload as OrderRefundedPayload,
          );
        });
      case CommerceEvents.InvoicePaid:
        return this.inbox.processOnce(envelope.id, CONSUMER, (m) =>
          this.reservations.sellByInvoice(
            m,
            envelope.payload as InvoicePaidPayload,
          ),
        );
      default:
        return false;
    }
  }
}
