import {
  ArtworkSnapshotPayload,
  CatalogEvents,
  EventEnvelope,
} from '@app/contracts';
import { InboxService } from '@app/database';
import { RabbitMqService } from '@app/messaging';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager } from 'typeorm';
import { NotificationTypes } from './notification.entity';
import { NotificationsService } from './notifications.service';

export const CATALOG_NOTIFICATIONS_QUEUE = 'social.catalog-notifications';
const CONSUMER = 'social.catalog-notifications';
const ROUTING_KEYS = [CatalogEvents.ArtworkPublished];

@Injectable()
export class CatalogNotificationsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CatalogNotificationsConsumer.name);

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly inbox: InboxService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('EVENT_CONSUMERS_ENABLED', 'true') !== 'true') return;
    await this.rabbit.subscribe({
      queue: CATALOG_NOTIFICATIONS_QUEUE,
      routingKeys: ROUTING_KEYS,
      prefetch: 10,
      handler: async (envelope) => {
        await this.handle(envelope);
      },
    });
  }

  async handle(envelope: EventEnvelope): Promise<boolean> {
    if (!(ROUTING_KEYS as string[]).includes(envelope.type)) return false;
    const artwork = envelope.payload as ArtworkSnapshotPayload;
    const done = await this.inbox.processOnce(envelope.id, CONSUMER, (m) =>
      this.onArtworkPublished(m, artwork),
    );
    if (done)
      this.logger.log(`Tạo thông báo tác phẩm mới ${artwork.artworkId}`);
    return done;
  }

  private async onArtworkPublished(
    m: EntityManager,
    artwork: ArtworkSnapshotPayload,
  ): Promise<void> {
    const artworkPathData = { artworkId: artwork.artworkId };

    await this.notifications.create(m, {
      userId: artwork.sellerId,
      type: NotificationTypes.ArtistArtworkPublished,
      targetType: 'artwork',
      targetId: artwork.artworkId,
      title: `Bạn đã đăng tác phẩm “${artwork.title}” thành công`,
      body: 'Tác phẩm của bạn đã được hiển thị công khai.',
      data: artworkPathData,
    });

    const followers = await m.query<{ follower_id: string }[]>(
      `SELECT follower_id FROM follows WHERE followee_id = $1`,
      [artwork.sellerId],
    );
    if (followers.length === 0) return;

    const artist = await this.notifications.actorSummary(m, artwork.sellerId);
    for (const follower of followers) {
      await this.notifications.create(m, {
        userId: follower.follower_id,
        actorId: artwork.sellerId,
        type: NotificationTypes.FollowedArtistArtworkPublished,
        targetType: 'artwork',
        targetId: artwork.artworkId,
        title: `${artist.fullName} vừa đăng một tác phẩm mới`,
        body: artwork.title,
        data: artworkPathData,
      });
    }
  }
}
