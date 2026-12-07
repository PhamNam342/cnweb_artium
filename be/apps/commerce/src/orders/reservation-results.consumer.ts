import {
  CatalogEvents,
  EventEnvelope,
  ReservationResultPayload,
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
import { PaymentsService } from '../payments/payments.service';
import { OrdersService } from './orders.service';

export const RESERVATION_RESULTS_QUEUE = 'commerce.reservation-results';
const CONSUMER = 'commerce.reservation-results';

/**
 * Kết quả giữ hàng từ catalog: thành công => tạo link thanh toán; thất bại => hủy đơn.
 * Kèm job hủy đơn quá hạn thanh toán mỗi 30 giây.
 */
@Injectable()
export class ReservationResultsConsumer
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ReservationResultsConsumer.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly inbox: InboxService,
    private readonly config: ConfigService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('EVENT_CONSUMERS_ENABLED', 'true') !== 'true') return;
    await this.rabbit.subscribe({
      queue: RESERVATION_RESULTS_QUEUE,
      routingKeys: [
        CatalogEvents.ReservationSucceeded,
        CatalogEvents.ReservationFailed,
      ],
      prefetch: 5,
      handler: async (envelope) => {
        await this.handle(envelope);
      },
    });
    this.timer = setInterval(() => {
      this.orders
        .expireDue()
        .then((n) => n && this.logger.log(`Hủy ${n} đơn quá hạn thanh toán`))
        .catch((e: Error) =>
          this.logger.error(`Hủy đơn quá hạn lỗi: ${e.message}`),
        );
    }, 30_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async handle(e: EventEnvelope): Promise<boolean> {
    const p = e.payload as ReservationResultPayload;
    if (e.type === CatalogEvents.ReservationSucceeded) {
      // Gọi PayOS ngoài transaction inbox: ghi inbox trước để không tạo link 2 lần
      const first = await this.inbox.processOnce(e.id, CONSUMER, () =>
        Promise.resolve(),
      );
      if (first) await this.payments.createForOrder(p.orderId);
      return first;
    }
    if (e.type === CatalogEvents.ReservationFailed) {
      const first = await this.inbox.processOnce(e.id, CONSUMER, () =>
        Promise.resolve(),
      );
      if (first)
        await this.orders.reservationFailed(p.orderId, p.problems ?? []);
      return first;
    }
    return false;
  }
}
