import {
  EventEnvelope,
  SocialCountChangedPayload,
  SocialEvents,
} from '@app/contracts';
import { InboxService } from '@app/database';
import { RabbitMqService } from '@app/messaging';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const SOCIAL_COUNTS_QUEUE = 'catalog.social-counts';
const CONSUMER = 'catalog.social-counts';

/**
 * Cập nhật số đếm của tác phẩm từ event social.*.changed.
 * Event mang số đếm mới nhất (không phải +1/-1) nên nhận trùng hoặc sai thứ tự vẫn đúng.
 * - social.reaction.changed (issue 01): artworks.like_count.
 * - social.comment.changed (issue 02): artworks.comment_count.
 */
const COLUMN_BY_EVENT: Record<string, 'like_count' | 'comment_count'> = {
  [SocialEvents.ReactionChanged]: 'like_count',
  [SocialEvents.CommentChanged]: 'comment_count',
};

@Injectable()
export class SocialCountsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(SocialCountsConsumer.name);

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly inbox: InboxService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('EVENT_CONSUMERS_ENABLED', 'true') !== 'true') return;
    await this.rabbit.subscribe({
      queue: SOCIAL_COUNTS_QUEUE,
      routingKeys: Object.keys(COLUMN_BY_EVENT),
      prefetch: 10,
      handler: async (envelope) => {
        await this.handle(envelope);
      },
    });
  }

  async handle(envelope: EventEnvelope): Promise<boolean> {
    const column = COLUMN_BY_EVENT[envelope.type];
    if (!column) return false;
    const p = envelope.payload as SocialCountChangedPayload;
    if (p.targetType !== 'artwork') return false; // moment... thuộc service khác
    const done = await this.inbox.processOnce(
      envelope.id,
      CONSUMER,
      async (m) => {
        await m.query(`UPDATE artworks SET ${column} = $2 WHERE id = $1`, [
          p.targetId,
          Math.max(0, p.count),
        ]);
      },
    );
    if (done) this.logger.log(`artwork ${p.targetId}: ${column} = ${p.count}`);
    return done;
  }
}
