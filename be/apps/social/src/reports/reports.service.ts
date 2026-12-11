import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Comment } from '../comments/comment.entity';
import { SocialTargetType } from '../targets';
import { CommentsService } from '../comments/comments.service';
import { Event, EventStatus } from '../events/entities/event.entity';
import { NotificationTypes } from '../notifications/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import {
  AdminReportsQueryDto,
  CreateReportDto,
  ModerateEventDto,
  ResolveReportsDto,
} from './dto/report.dto';
import {
  Report,
  ReportReason,
  ReportResolution,
  ReportStatus,
  ReportTargetType,
} from './report.entity';

/** Mỗi người tối đa ngần này báo cáo / 24 giờ. */
export const REPORTS_PER_DAY = 20;

export const REASON_LABEL: Record<ReportReason, string> = {
  spam: 'Spam / quảng cáo',
  inappropriate: 'Nội dung không phù hợp',
  copyright: 'Vi phạm bản quyền',
  scam: 'Lừa đảo',
  harassment: 'Quấy rối / xúc phạm',
  other: 'Lý do khác',
};

const TYPE_LABEL: Record<ReportTargetType, string> = {
  artwork: 'tác phẩm',
  event: 'sự kiện',
  comment: 'bình luận',
  user: 'tài khoản',
};

export interface ReportTargetPreview {
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  /** Đường dẫn trên web (null nếu không còn xem được). */
  url: string | null;
  owner: {
    id: string;
    fullName: string;
    sellerSlug: string | null;
    isActive: boolean;
  } | null;
  /** Nội dung hiện đã bị ẩn / gỡ / khóa chưa. */
  hidden: boolean;
  exists: boolean;
}

export interface ReportGroupView {
  targetType: ReportTargetType;
  targetId: string;
  reportCount: number;
  reasons: Partial<Record<ReportReason, number>>;
  firstReportedAt: string;
  lastReportedAt: string;
  status: ReportStatus;
  resolution: ReportResolution | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  target: ReportTargetPreview;
}

export interface ReportView {
  id: string;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  createdAt: string;
  reporter: { id: string; fullName: string; email: string | null } | null;
}

export interface ReportStats {
  open: number;
  openTargets: number;
  resolvedInPeriod: number;
  dismissedInPeriod: number;
  byReason: Partial<Record<ReportReason, number>>;
  events: { upcoming: number; hidden: number; newInPeriod: number };
  commentsInPeriod: number;
}

function iso(d: Date | string | null): string | null {
  return d ? new Date(d).toISOString() : null;
}

/**
 * Báo cáo vi phạm + kiểm duyệt nội dung cộng đồng.
 * Người dùng báo cáo tác phẩm / sự kiện / bình luận / tài khoản; quản trị viên xem theo
 * từng đối tượng (gộp mọi báo cáo) và xử lý một lần: ẩn nội dung, khóa tài khoản hoặc bỏ qua.
 */
@Injectable()
export class ReportsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly comments: CommentsService,
    private readonly notifications: NotificationsService,
  ) {}

  /* ------------------------------------------------------------ người dùng */

  async create(
    user: AuthUser,
    dto: CreateReportDto,
  ): Promise<{ id: string; status: ReportStatus; duplicate: boolean }> {
    const owner = await this.ownerOf(dto.targetType, dto.targetId, true);
    if (owner === user.id) {
      throw new BadRequestException(
        `Không thể báo cáo ${TYPE_LABEL[dto.targetType]} của chính bạn`,
      );
    }
    const repo = this.ds.getRepository(Report);
    const existing = await repo.findOne({
      where: {
        reporterId: user.id,
        targetType: dto.targetType,
        targetId: dto.targetId,
        status: ReportStatus.Open,
      },
    });
    if (existing) {
      return { id: existing.id, status: existing.status, duplicate: true };
    }
    const [{ n }] = await this.ds.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM reports
        WHERE reporter_id = $1 AND created_at > now() - interval '24 hours'`,
      [user.id],
    );
    if (n >= REPORTS_PER_DAY) {
      throw new HttpException(
        'Bạn đã gửi quá nhiều báo cáo hôm nay, vui lòng thử lại sau',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const saved = await repo.save(
      repo.create({
        reporterId: user.id,
        targetType: dto.targetType,
        targetId: dto.targetId,
        targetOwnerId: owner,
        reason: dto.reason,
        note: dto.note ?? null,
      }),
    );
    return { id: saved.id, status: saved.status, duplicate: false };
  }

  /* ------------------------------------------------------------ quản trị */

  /** Danh sách gộp theo đối tượng; đang mở: nhiều báo cáo nhất lên trước. */
  async groups(q: AdminReportsQueryDto): Promise<Page<ReportGroupView>> {
    const status = q.status ?? ReportStatus.Open;
    const params: unknown[] = [status];
    let typeFilter = '';
    if (q.targetType) {
      params.push(q.targetType);
      typeFilter = `AND target_type = $${params.length}`;
    }
    const base = `FROM reports WHERE status = $1 ${typeFilter}`;
    const [{ total }] = await this.ds.query<{ total: number }[]>(
      `SELECT count(*)::int AS total FROM (SELECT 1 ${base} GROUP BY target_type, target_id) g`,
      params,
    );
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const order =
      status === ReportStatus.Open
        ? 'report_count DESC, last_at DESC'
        : 'resolved_at DESC NULLS LAST, last_at DESC';
    const rows = await this.ds.query<
      {
        target_type: ReportTargetType;
        target_id: string;
        report_count: number;
        first_at: Date;
        last_at: Date;
        resolved_at: Date | null;
        resolution: ReportResolution | null;
        resolution_note: string | null;
        reasons: Record<string, number>;
      }[]
    >(
      `SELECT g.*, (
          SELECT jsonb_object_agg(reason, c) FROM (
            SELECT reason, count(*)::int AS c ${base}
               AND target_type = g.target_type AND target_id = g.target_id
             GROUP BY reason) r) AS reasons
         FROM (
           SELECT target_type, target_id,
                  count(*)::int AS report_count,
                  min(created_at) AS first_at,
                  max(created_at) AS last_at,
                  max(resolved_at) AS resolved_at,
                  (array_agg(resolution ORDER BY resolved_at DESC NULLS LAST))[1] AS resolution,
                  (array_agg(resolution_note ORDER BY resolved_at DESC NULLS LAST))[1] AS resolution_note
             ${base}
            GROUP BY target_type, target_id
         ) g
        ORDER BY ${order}
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const previews = await Promise.all(
      rows.map((r) => this.preview(r.target_type, r.target_id)),
    );
    return toPage(
      rows.map((r, i) => ({
        targetType: r.target_type,
        targetId: r.target_id,
        reportCount: r.report_count,
        reasons: r.reasons ?? {},
        firstReportedAt: iso(r.first_at)!,
        lastReportedAt: iso(r.last_at)!,
        status,
        resolution: r.resolution,
        resolutionNote: r.resolution_note,
        resolvedAt: iso(r.resolved_at),
        target: previews[i],
      })),
      total,
      q,
    );
  }

  /** Mọi báo cáo về một đối tượng (kèm người báo cáo), mới nhất trước. */
  async forTarget(
    targetType: ReportTargetType,
    targetId: string,
  ): Promise<{ target: ReportTargetPreview; reports: ReportView[] }> {
    const rows = await this.ds.query<
      {
        id: string;
        reason: ReportReason;
        note: string | null;
        status: ReportStatus;
        created_at: Date;
        reporter_id: string;
        full_name: string | null;
        email: string | null;
      }[]
    >(
      `SELECT r.id, r.reason, r.note, r.status, r.created_at, r.reporter_id, u.full_name, u.email
         FROM reports r LEFT JOIN user_summaries u ON u.user_id = r.reporter_id
        WHERE r.target_type = $1 AND r.target_id = $2
        ORDER BY r.created_at DESC
        LIMIT 100`,
      [targetType, targetId],
    );
    return {
      target: await this.preview(targetType, targetId),
      reports: rows.map((r) => ({
        id: r.id,
        reason: r.reason,
        note: r.note,
        status: r.status,
        createdAt: iso(r.created_at)!,
        reporter: r.full_name
          ? { id: r.reporter_id, fullName: r.full_name, email: r.email }
          : null,
      })),
    };
  }

  /**
   * Xử lý mọi báo cáo đang mở của một đối tượng.
   * content_hidden: sự kiện bị ẩn / bình luận bị gỡ tại đây (tác phẩm: catalog đã ẩn trước);
   * báo cho chủ nội dung. Người báo cáo nhận thông báo kết quả.
   */
  async resolve(
    admin: AuthUser,
    dto: ResolveReportsDto,
  ): Promise<{ resolved: number }> {
    if (
      dto.resolution === ReportResolution.ContentHidden &&
      dto.targetType === ReportTargetType.User
    ) {
      throw new BadRequestException(
        'Với tài khoản, hãy chọn khóa tài khoản hoặc bỏ qua',
      );
    }
    return this.ds.transaction(async (m) => {
      const open = await m.getRepository(Report).find({
        where: {
          targetType: dto.targetType,
          targetId: dto.targetId,
          status: ReportStatus.Open,
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (dto.resolution === ReportResolution.ContentHidden) {
        await this.hideContent(m, dto.targetType, dto.targetId, dto.note);
      }
      if (open.length === 0) return { resolved: 0 };
      const status =
        dto.resolution === ReportResolution.NoAction
          ? ReportStatus.Dismissed
          : ReportStatus.Resolved;
      const now = new Date();
      await m.getRepository(Report).update(
        open.map((r) => r.id),
        {
          status,
          resolution: dto.resolution,
          resolutionNote: dto.note ?? null,
          resolvedBy: admin.id,
          resolvedAt: now,
        },
      );
      const what = TYPE_LABEL[dto.targetType];
      for (const reporterId of new Set(open.map((r) => r.reporterId))) {
        await this.notifications.create(m, {
          userId: reporterId,
          actorId: null,
          type: NotificationTypes.ReportResolved,
          targetType: dto.targetType,
          targetId: dto.targetId,
          title:
            status === ReportStatus.Resolved
              ? `Cảm ơn bạn! Báo cáo về ${what} đã được xử lý`
              : `Báo cáo về ${what} đã được xem xét`,
          body:
            status === ReportStatus.Resolved
              ? dto.resolution === ReportResolution.UserSuspended
                ? 'Tài khoản vi phạm đã bị khóa.'
                : 'Nội dung vi phạm đã được gỡ khỏi Artium.'
              : 'Sau khi xem xét, nội dung chưa vi phạm quy định cộng đồng.',
          data: { resolution: dto.resolution },
        });
      }
      return { resolved: open.length };
    });
  }

  /** Ẩn / hiện lại sự kiện trực tiếp (không qua báo cáo). */
  async moderateEvent(
    id: string,
    dto: ModerateEventDto,
  ): Promise<{ id: string; hidden: boolean; reason: string | null }> {
    if (dto.hidden && !dto.reason) {
      throw new BadRequestException('Nhập lý do ẩn sự kiện');
    }
    return this.ds.transaction(async (m) => {
      if (dto.hidden) {
        await this.hideContent(m, ReportTargetType.Event, id, dto.reason);
      } else {
        const ev = await m.findOne(Event, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!ev) throw new NotFoundException('Không tìm thấy sự kiện');
        ev.moderationHiddenAt = null;
        ev.moderationReason = null;
        await m.save(ev);
      }
      const ev = await m.findOneByOrFail(Event, { id });
      return {
        id,
        hidden: !!ev.moderationHiddenAt,
        reason: ev.moderationReason,
      };
    });
  }

  async stats(days = 30): Promise<ReportStats> {
    const [r] = await this.ds.query<
      {
        open: number;
        open_targets: number;
        resolved: number;
        dismissed: number;
        by_reason: Record<string, number> | null;
        upcoming: number;
        hidden: number;
        new_events: number;
        comments: number;
      }[]
    >(
      `SELECT
         (SELECT count(*)::int FROM reports WHERE status = 'open') AS open,
         (SELECT count(DISTINCT (target_type, target_id))::int FROM reports WHERE status = 'open') AS open_targets,
         (SELECT count(*)::int FROM reports WHERE status = 'resolved' AND resolved_at >= now() - make_interval(days => $1)) AS resolved,
         (SELECT count(*)::int FROM reports WHERE status = 'dismissed' AND resolved_at >= now() - make_interval(days => $1)) AS dismissed,
         (SELECT jsonb_object_agg(reason, c) FROM (
            SELECT reason, count(*)::int AS c FROM reports WHERE status = 'open' GROUP BY reason) x) AS by_reason,
         (SELECT count(*)::int FROM events WHERE status = 'published' AND ends_at >= now() AND moderation_hidden_at IS NULL) AS upcoming,
         (SELECT count(*)::int FROM events WHERE moderation_hidden_at IS NOT NULL) AS hidden,
         (SELECT count(*)::int FROM events WHERE published_at >= now() - make_interval(days => $1)) AS new_events,
         (SELECT count(*)::int FROM comments WHERE created_at >= now() - make_interval(days => $1)) AS comments`,
      [days],
    );
    return {
      open: r.open,
      openTargets: r.open_targets,
      resolvedInPeriod: r.resolved,
      dismissedInPeriod: r.dismissed,
      byReason: r.by_reason ?? {},
      events: {
        upcoming: r.upcoming,
        hidden: r.hidden,
        newInPeriod: r.new_events,
      },
      commentsInPeriod: r.comments,
    };
  }

  /* ------------------------------------------------------------ nội bộ */

  private async hideContent(
    m: EntityManager,
    type: ReportTargetType,
    id: string,
    reason?: string,
  ): Promise<void> {
    if (type === ReportTargetType.Event) {
      const ev = await m.findOne(Event, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!ev) throw new NotFoundException('Không tìm thấy sự kiện');
      if (ev.moderationHiddenAt && ev.moderationReason === (reason ?? null))
        return;
      const first = !ev.moderationHiddenAt;
      ev.moderationHiddenAt ??= new Date();
      ev.moderationReason = reason ?? null;
      await m.save(ev);
      if (first) {
        await this.notifyOwner(
          m,
          ev.organizerId,
          'event',
          ev.id,
          `Sự kiện "${ev.title}" đã bị ẩn`,
          reason,
        );
      }
      return;
    }
    if (type === ReportTargetType.Comment) {
      const c = await this.comments.moderate(m, id);
      if (c) {
        await this.notifyOwner(
          m,
          c.userId,
          'comment',
          c.id,
          'Bình luận của bạn đã bị gỡ',
          reason,
          { targetType: c.targetType, targetId: c.targetId },
        );
      }
      return;
    }
    if (type === ReportTargetType.Artwork) {
      // Tác phẩm do catalog ẩn (PATCH /admin/artworks/:id/moderation); ở đây chỉ báo cho nghệ sĩ.
      const [a] = await m.query<{ seller_id: string; title: string }[]>(
        `SELECT seller_id, title FROM artwork_summaries WHERE artwork_id = $1`,
        [id],
      );
      if (a) {
        await this.notifyOwner(
          m,
          a.seller_id,
          'artwork',
          id,
          `Tác phẩm "${a.title}" đã bị ẩn`,
          reason,
        );
      }
    }
  }

  private async notifyOwner(
    m: EntityManager,
    userId: string,
    targetType: string,
    targetId: string,
    title: string,
    reason?: string,
    data: Record<string, unknown> = {},
  ): Promise<void> {
    await this.notifications.create(m, {
      userId,
      actorId: null,
      type: NotificationTypes.ContentModerated,
      targetType,
      targetId,
      title,
      body: reason
        ? `Lý do: ${reason}. Nếu cho rằng đây là nhầm lẫn, hãy liên hệ hỗ trợ Artium.`
        : 'Nội dung vi phạm quy định cộng đồng Artium.',
      data,
    });
  }

  /** Chủ nội dung; requireVisible => nội dung phải đang hiển thị công khai (để báo cáo). */
  private async ownerOf(
    type: ReportTargetType,
    id: string,
    requireVisible: boolean,
  ): Promise<string | null> {
    const notFound = () =>
      new NotFoundException(`Không tìm thấy ${TYPE_LABEL[type]}`);
    switch (type) {
      case ReportTargetType.Artwork: {
        const [a] = await this.ds.query<
          { seller_id: string; is_public: boolean }[]
        >(
          `SELECT seller_id, is_public FROM artwork_summaries WHERE artwork_id = $1`,
          [id],
        );
        if (!a || (requireVisible && !a.is_public)) throw notFound();
        return a.seller_id;
      }
      case ReportTargetType.Event: {
        const ev = await this.ds
          .getRepository(Event)
          .findOne({ where: { id } });
        if (
          !ev ||
          (requireVisible &&
            (ev.status === EventStatus.Draft || ev.moderationHiddenAt))
        )
          throw notFound();
        return ev.organizerId;
      }
      case ReportTargetType.Comment: {
        const c = await this.ds
          .getRepository(Comment)
          .findOne({ where: { id } });
        if (!c || (requireVisible && c.deletedAt)) throw notFound();
        return c.userId;
      }
      case ReportTargetType.User: {
        const [u] = await this.ds.query<{ user_id: string }[]>(
          `SELECT user_id FROM user_summaries WHERE user_id = $1`,
          [id],
        );
        if (!u) throw notFound();
        return u.user_id;
      }
    }
  }

  private async preview(
    type: ReportTargetType,
    id: string,
  ): Promise<ReportTargetPreview> {
    const owner = async (userId: string | null) => {
      if (!userId) return null;
      const [u] = await this.ds.query<
        { full_name: string; seller_slug: string | null; is_active: boolean }[]
      >(
        `SELECT full_name, seller_slug, is_active FROM user_summaries WHERE user_id = $1`,
        [userId],
      );
      return u
        ? {
            id: userId,
            fullName: u.full_name,
            sellerSlug: u.seller_slug,
            isActive: u.is_active,
          }
        : null;
    };
    const missing: ReportTargetPreview = {
      title: `(${TYPE_LABEL[type]} không còn tồn tại)`,
      subtitle: null,
      imageUrl: null,
      url: null,
      owner: null,
      hidden: true,
      exists: false,
    };
    switch (type) {
      case ReportTargetType.Artwork: {
        const [a] = await this.ds.query<
          {
            title: string;
            cover_image_url: string | null;
            seller_id: string;
            is_public: boolean;
          }[]
        >(
          `SELECT title, cover_image_url, seller_id, is_public FROM artwork_summaries WHERE artwork_id = $1`,
          [id],
        );
        if (!a) return missing;
        return {
          title: a.title,
          subtitle: 'Tác phẩm',
          imageUrl: a.cover_image_url,
          url: `/artworks/${id}`,
          owner: await owner(a.seller_id),
          hidden: !a.is_public,
          exists: true,
        };
      }
      case ReportTargetType.Event: {
        const ev = await this.ds
          .getRepository(Event)
          .findOne({ where: { id } });
        if (!ev) return missing;
        return {
          title: ev.title,
          subtitle:
            ev.status === EventStatus.Cancelled
              ? 'Sự kiện (đã hủy)'
              : 'Sự kiện',
          imageUrl: ev.coverImageUrl,
          url: `/events/${id}`,
          owner: await owner(ev.organizerId),
          hidden: !!ev.moderationHiddenAt,
          exists: true,
        };
      }
      case ReportTargetType.Comment: {
        const c = await this.ds
          .getRepository(Comment)
          .findOne({ where: { id } });
        if (!c) return missing;
        return {
          title:
            c.deletedAt && !c.moderatedAt
              ? '(bình luận đã bị tác giả xóa)'
              : c.content,
          subtitle: `Bình luận trên ${c.targetType === SocialTargetType.Artwork ? 'tác phẩm' : c.targetType}`,
          imageUrl: null,
          url:
            c.targetType === SocialTargetType.Artwork
              ? `/artworks/${c.targetId}`
              : null,
          owner: await owner(c.userId),
          hidden: !!c.deletedAt,
          exists: true,
        };
      }
      case ReportTargetType.User: {
        const o = await owner(id);
        if (!o) return missing;
        const [u] = await this.ds.query<{ avatar_url: string | null }[]>(
          `SELECT avatar_url FROM user_summaries WHERE user_id = $1`,
          [id],
        );
        return {
          title: o.fullName,
          subtitle: o.sellerSlug ? `Nghệ sĩ @${o.sellerSlug}` : 'Tài khoản',
          imageUrl: u?.avatar_url ?? null,
          url: o.sellerSlug ? `/artists/${o.sellerSlug}` : null,
          owner: o,
          hidden: !o.isActive,
          exists: true,
        };
      }
    }
  }
}
