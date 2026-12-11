import { AuthUser, Page, PageQueryDto, toPage } from '@app/common';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { publishToUser } from '../realtime/realtime-events';
import { UserSummary } from '../summaries/user-summary.entity';
import {
  CreateNotificationInput,
  MarkAllReadView,
  MarkReadView,
  NotificationActor,
  NotificationView,
  UnreadCountView,
} from './dto/notification.dto';
import { Notification, NotificationTypes } from './notification.entity';

export const NOTIFICATION_NOT_FOUND = 'Không tìm thấy thông báo';
const FALLBACK_ACTOR_NAME = 'Người dùng Artium';

const DEDUP_TYPES = new Set<string>([
  NotificationTypes.ReactionCreated,
  NotificationTypes.Followed,
]);

export function truncateSnippet(
  text: string | null | undefined,
  max = 140,
): string | null {
  const clean = text?.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

@Injectable()
export class NotificationsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /**
   * Tạo thông báo trong transaction có sẵn.
   * - Tự tương tác (actorId === userId) => bỏ qua, trả false.
   * - Với social.reaction.created / social.followed: dùng partial unique index + ON CONFLICT DO NOTHING để chống trùng.
   */
  async create(
    m: EntityManager,
    input: CreateNotificationInput,
  ): Promise<boolean> {
    if (input.actorId && input.actorId === input.userId) return false;
    const title = input.title.trim().slice(0, 255);
    const body = input.body?.trim() ? input.body.trim() : null;
    const data = JSON.stringify(input.data ?? {});
    const params = [
      input.userId,
      input.actorId ?? null,
      input.type,
      input.targetType ?? null,
      input.targetId ?? null,
      title,
      body,
      data,
    ];

    const onConflict = DEDUP_TYPES.has(input.type)
      ? `ON CONFLICT (user_id, type, actor_id, target_type, target_id)
         WHERE type IN ('social.reaction.created', 'social.followed')
         DO NOTHING`
      : '';

    const rows = await m.query<{ id: string }[]>(
      `INSERT INTO notifications (user_id, actor_id, type, target_type, target_id, title, body, data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ${onConflict}
       RETURNING id`,
      params,
    );
    if (rows.length > 0)
      await publishToUser(m, input.userId, {
        type: 'notification.created',
        notificationId: rows[0].id,
      });
    return rows.length > 0;
  }

  /** Tra tên hiển thị mới nhất của actor từ user_summaries (trong transaction). */
  async actorSummary(
    m: EntityManager,
    actorId: string,
  ): Promise<{ fullName: string; sellerSlug: string | null }> {
    const u = await m.findOne(UserSummary, { where: { userId: actorId } });
    return {
      fullName: u?.fullName?.trim() || FALLBACK_ACTOR_NAME,
      sellerSlug: u?.sellerSlug ?? null,
    };
  }

  async list(user: AuthUser, q: PageQueryDto): Promise<Page<NotificationView>> {
    const repo = this.ds.getRepository(Notification);
    const [total, rows] = await Promise.all([
      repo.countBy({ userId: user.id }),
      repo.find({
        where: { userId: user.id },
        order: { createdAt: 'DESC', id: 'DESC' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    const items = await this.toViews(rows);
    return toPage(items, total, q);
  }

  async unreadCount(user: AuthUser): Promise<UnreadCountView> {
    const [row] = await this.ds.query<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [user.id],
    );
    return { count: row.count };
  }

  async markRead(user: AuthUser, id: string): Promise<MarkReadView> {
    await this.ds.query(
      `UPDATE notifications
          SET read_at = COALESCE(read_at, now())
        WHERE id = $1 AND user_id = $2`,
      [id, user.id],
    );
    const notification = await this.ds.getRepository(Notification).findOne({
      where: { id, userId: user.id },
      select: { id: true, readAt: true },
    });
    if (!notification?.readAt) {
      throw new NotFoundException(NOTIFICATION_NOT_FOUND);
    }
    const { count } = await this.unreadCount(user);
    return {
      id: notification.id,
      readAt: notification.readAt.toISOString(),
      unreadCount: count,
    };
  }

  async markAllRead(user: AuthUser): Promise<MarkAllReadView> {
    const rows = await this.ds.query<{ id: string }[]>(
      `UPDATE notifications
          SET read_at = now()
        WHERE user_id = $1 AND read_at IS NULL
        RETURNING id`,
      [user.id],
    );
    return { updatedCount: rows.length, unreadCount: 0 };
  }

  private async toViews(rows: Notification[]): Promise<NotificationView[]> {
    if (rows.length === 0) return [];
    const actorIds = [
      ...new Set(rows.map((r) => r.actorId).filter((id): id is string => !!id)),
    ];
    const actors = actorIds.length
      ? await this.ds
          .getRepository(UserSummary)
          .findBy({ userId: In(actorIds) })
      : [];
    const byId = new Map(actors.map((u) => [u.userId, u]));

    return rows.map((r) => {
      const u = r.actorId ? byId.get(r.actorId) : undefined;
      const actor: NotificationActor | null = r.actorId
        ? {
            id: r.actorId,
            fullName: u?.fullName?.trim() || FALLBACK_ACTOR_NAME,
            avatarUrl: u?.avatarUrl ?? null,
            sellerSlug:
              u?.sellerSlug ??
              (typeof r.data?.sellerSlug === 'string'
                ? r.data.sellerSlug
                : null),
          }
        : null;
      return {
        id: r.id,
        type: r.type,
        targetType: r.targetType,
        targetId: r.targetId,
        title: r.title,
        body: r.body,
        data: r.data ?? {},
        actor,
        readAt: r.readAt ? r.readAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }
}
