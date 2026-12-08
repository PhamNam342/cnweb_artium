import type { AuthUser } from '@app/common';
import { SocialCountChangedPayload, SocialEvents } from '@app/contracts';
import { OutboxService } from '@app/database';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Comment } from '../comments/comment.entity';
import { Moment } from '../moments/entities/moment.entity';
import { NotificationTypes } from '../notifications/notification.entity';
import {
  NotificationsService,
  truncateSnippet,
} from '../notifications/notifications.service';
import { ArtworkSummary } from '../summaries/artwork-summary.entity';
import { TargetRegistry } from '../targets/target-registry';
import {
  LIKEABLE_TYPES,
  LikeableType,
  ReactionState,
} from './dto/reaction.dto';
import { Reaction } from './reaction.entity';

/**
 * Like / bỏ like (issue 01). Mỗi thay đổi thật: đếm lại trong cùng transaction, ghi số đếm vào đối tượng
 * (moment, bình luận) và outbox social.reaction.changed (catalog cập nhật artworks.like_count).
 */
@Injectable()
export class ReactionsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly registry: TargetRegistry,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationsService,
  ) {}

  like(user: AuthUser, type: string, id: string): Promise<ReactionState> {
    const t = this.assertType(type);
    return this.ds.transaction(async (m) => {
      const info = await this.registry.require(m, t, id, user.id);
      const inserted = await m.query<{ id: string }[]>(
        `INSERT INTO reactions (user_id, target_type, target_id, target_owner_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, target_type, target_id) DO NOTHING RETURNING id`,
        [user.id, t, id, info.ownerId],
      );
      const count = await this.count(m, t, id);
      if (inserted.length) {
        await this.sync(m, t, id, info.ownerId, count);
        await this.notifyLike(m, user.id, t, id, info.ownerId);
      }
      return { liked: true, count };
    });
  }

  /** Bỏ like được cả khi đối tượng đã bị gỡ / hết hạn (không bắt buộc visible). */
  unlike(user: AuthUser, type: string, id: string): Promise<ReactionState> {
    const t = this.assertType(type);
    return this.ds.transaction(async (m) => {
      // Với DELETE ... RETURNING, driver postgres của TypeORM trả [rows, số dòng]
      const [deleted] = await m.query<[{ target_owner_id: string }[], number]>(
        `DELETE FROM reactions
          WHERE user_id = $1 AND target_type = $2 AND target_id = $3
          RETURNING target_owner_id`,
        [user.id, t, id],
      );
      const count = await this.count(m, t, id);
      if (deleted.length) {
        await this.sync(m, t, id, deleted[0].target_owner_id, count);
      }
      return { liked: false, count };
    });
  }

  async get(
    type: string,
    id: string,
    viewer?: AuthUser,
  ): Promise<ReactionState> {
    const map = await this.status(type, [id], viewer);
    return map[id];
  }

  /** Trạng thái của nhiều đối tượng: 2 query cho cả danh sách. Id không có like vẫn trả count 0. */
  async status(
    type: string,
    ids: string[],
    viewer?: AuthUser,
  ): Promise<Record<string, ReactionState>> {
    const t = this.assertType(type);
    const [counts, mine] = await Promise.all([
      this.ds.query<{ target_id: string; n: string }[]>(
        `SELECT target_id, COUNT(*) AS n FROM reactions
          WHERE target_type = $1 AND target_id = ANY($2) GROUP BY target_id`,
        [t, ids],
      ),
      viewer
        ? this.ds.query<{ target_id: string }[]>(
            `SELECT target_id FROM reactions
              WHERE user_id = $1 AND target_type = $2 AND target_id = ANY($3)`,
            [viewer.id, t, ids],
          )
        : Promise.resolve([]),
    ]);
    const byId = new Map(counts.map((c) => [c.target_id, Number(c.n)]));
    const liked = new Set(mine.map((r) => r.target_id));
    return Object.fromEntries(
      ids.map((id) => [id, { liked: liked.has(id), count: byId.get(id) ?? 0 }]),
    );
  }

  private assertType(type: string): LikeableType {
    if (!(LIKEABLE_TYPES as readonly string[]).includes(type)) {
      throw new BadRequestException('Không like được loại đối tượng này');
    }
    return type as LikeableType;
  }

  private count(m: EntityManager, type: LikeableType, id: string) {
    return m.countBy(Reaction, {
      targetType: type as Reaction['targetType'],
      targetId: id,
    });
  }

  private async sync(
    m: EntityManager,
    type: LikeableType,
    id: string,
    ownerId: string,
    count: number,
  ): Promise<void> {
    await this.registry.setCount(m, type, id, 'reactions', count);
    await this.outbox.enqueue(m, {
      aggregateType: type,
      aggregateId: id,
      type: SocialEvents.ReactionChanged,
      payload: {
        targetType: type,
        targetId: id,
        targetOwnerId: ownerId,
        count,
      } satisfies SocialCountChangedPayload,
    });
  }

  private async notifyLike(
    m: EntityManager,
    actorId: string,
    targetType: LikeableType,
    targetId: string,
    ownerId: string,
  ): Promise<void> {
    if (actorId === ownerId) return;
    const actor = await this.notifications.actorSummary(m, actorId);
    let title = `${actor.fullName} đã thích tác phẩm của bạn`;
    let body: string | null = null;
    const data: Record<string, unknown> = {};

    if (targetType === 'artwork') {
      const art = await m.findOne(ArtworkSummary, {
        where: { artworkId: targetId },
      });
      body = art?.title ?? null;
      data.artworkId = targetId;
    } else if (targetType === 'moment') {
      const moment = await m.findOne(Moment, { where: { id: targetId } });
      title = `${actor.fullName} đã thích moment của bạn`;
      body = truncateSnippet(moment?.caption);
      data.momentId = targetId;
    } else {
      const comment = await m.findOne(Comment, { where: { id: targetId } });
      title = `${actor.fullName} đã thích bình luận của bạn`;
      body = truncateSnippet(comment?.content);
      data.commentId = targetId;
      if ((comment?.targetType as string) === 'artwork') {
        data.artworkId = comment!.targetId;
      } else if ((comment?.targetType as string) === 'moment') {
        data.momentId = comment!.targetId;
      }
    }

    await this.notifications.create(m, {
      userId: ownerId,
      actorId,
      type: NotificationTypes.ReactionCreated,
      targetType,
      targetId,
      title,
      body,
      data,
    });
  }
}
