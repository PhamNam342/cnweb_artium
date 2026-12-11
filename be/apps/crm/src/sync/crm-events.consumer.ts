import {
  CatalogEvents,
  CommerceEvents,
  EventEnvelope,
  IdentityEvents,
  SocialEvents,
} from '@app/contracts';
import { InboxService } from '@app/database';
import { RabbitMqService } from '@app/messaging';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContactSyncService } from './contact-sync.service';

export const CRM_EVENTS_QUEUE = 'crm.events';
const CONSUMER = 'crm.contact-sync';

export const CRM_ROUTING_KEYS = [
  IdentityEvents.UserRegistered,
  IdentityEvents.UserUpdated,
  IdentityEvents.SellerProfileUpserted,
  CatalogEvents.ArtworkPublished,
  CatalogEvents.ArtworkUpdated,
  CatalogEvents.ArtworkArchived,
  CommerceEvents.OrderPaid,
  CommerceEvents.InvoicePaid,
  SocialEvents.EventRegistered,
  SocialEvents.InquiryStarted,
] as string[];

/** Một hàng đợi cho mọi event CRM cần; idempotent nhờ inbox (khóa = id event). */
@Injectable()
export class CrmEventsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CrmEventsConsumer.name);

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly inbox: InboxService,
    private readonly config: ConfigService,
    private readonly sync: ContactSyncService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('EVENT_CONSUMERS_ENABLED', 'true') !== 'true') return;
    await this.rabbit.subscribe({
      queue: CRM_EVENTS_QUEUE,
      routingKeys: CRM_ROUTING_KEYS,
      prefetch: 10,
      handler: async (envelope) => {
        await this.handle(envelope);
      },
    });
  }

  /** true nếu event được áp dụng lần đầu. */
  async handle(envelope: EventEnvelope): Promise<boolean> {
    if (!CRM_ROUTING_KEYS.includes(envelope.type)) return false;
    const done = await this.inbox.processOnce(envelope.id, CONSUMER, (m) =>
      this.sync.apply(m, envelope),
    );
    if (done) this.logger.debug(`Đã áp ${envelope.type}`);
    return done;
  }
}
