import {
  ArtworkSnapshotPayload,
  CatalogEvents,
  EventEnvelope,
  IdentityEvents,
  SellerProfileUpsertedPayload,
} from '@app/contracts';
import { InboxService } from '@app/database';
import { RabbitMqService } from '@app/messaging';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const COMMERCE_PROJECTION_QUEUE = 'commerce.projections';
const CONSUMER = 'commerce.projections';

const ARTWORK_EVENTS: string[] = [
  CatalogEvents.ArtworkPublished,
  CatalogEvents.ArtworkUpdated,
  CatalogEvents.ArtworkArchived,
];

/**
 * Giữ bản sao tác phẩm (giá, tồn kho, trạng thái) và tên nghệ sĩ cho giỏ hàng / đơn hàng.
 * Idempotent nhờ inbox; event đến trễ (occurredAt cũ hơn) không ghi đè.
 */
@Injectable()
export class CatalogProjectionConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CatalogProjectionConsumer.name);

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly inbox: InboxService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('EVENT_CONSUMERS_ENABLED', 'true') !== 'true') return;
    await this.rabbit.subscribe({
      queue: COMMERCE_PROJECTION_QUEUE,
      routingKeys: [...ARTWORK_EVENTS, IdentityEvents.SellerProfileUpserted],
      prefetch: 10,
      handler: async (envelope) => {
        await this.handle(envelope);
      },
    });
  }

  async handle(e: EventEnvelope): Promise<boolean> {
    if (e.type === IdentityEvents.SellerProfileUpserted) {
      const p = e.payload as SellerProfileUpsertedPayload;
      return this.inbox.processOnce(e.id, CONSUMER, async (m) => {
        await m.query(
          `INSERT INTO seller_summaries (seller_id, display_name, slug, avatar_url, updated_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (seller_id) DO UPDATE SET
             display_name = EXCLUDED.display_name, slug = EXCLUDED.slug,
             avatar_url = EXCLUDED.avatar_url, updated_at = EXCLUDED.updated_at
           WHERE seller_summaries.updated_at <= EXCLUDED.updated_at`,
          [p.sellerId, p.displayName, p.slug, p.avatarUrl, e.occurredAt],
        );
      });
    }
    if (!ARTWORK_EVENTS.includes(e.type)) return false;
    const p = e.payload as ArtworkSnapshotPayload;
    // Gỡ / lưu trữ / xóa: payload vẫn mang status hiện tại; xóa thì coi như archived
    const status = p.reason === 'deleted' ? 'archived' : p.status;
    const done = await this.inbox.processOnce(e.id, CONSUMER, async (m) => {
      await m.query(
        `INSERT INTO artwork_summaries
           (artwork_id, seller_id, title, cover_image_url, listing_type, status, price, quantity_available, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (artwork_id) DO UPDATE SET
           seller_id = EXCLUDED.seller_id, title = EXCLUDED.title,
           cover_image_url = EXCLUDED.cover_image_url, listing_type = EXCLUDED.listing_type,
           status = EXCLUDED.status, price = EXCLUDED.price,
           quantity_available = EXCLUDED.quantity_available, updated_at = EXCLUDED.updated_at
         WHERE artwork_summaries.updated_at <= EXCLUDED.updated_at`,
        [
          p.artworkId,
          p.sellerId,
          p.title,
          p.coverImageUrl,
          p.listingType,
          status,
          p.price,
          p.quantityAvailable,
          e.occurredAt,
        ],
      );
    });
    if (done) this.logger.log(`artwork_summary ${p.artworkId}: ${status}`);
    return done;
  }
}
