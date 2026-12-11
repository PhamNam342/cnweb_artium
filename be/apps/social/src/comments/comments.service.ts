import { AuthUser, Page, PageQueryDto, toPage } from '@app/common';
import { SocialEvents, SocialCountChangedPayload } from '@app/contracts';
import { OutboxService } from '@app/database';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { NotificationTypes } from '../notifications/notification.entity';
import {
  NotificationsService,
  truncateSnippet,
} from '../notifications/notifications.service';
import { ArtworkSummary } from '../summaries/artwork-summary.entity';
import { UserSummary } from '../summaries/user-summary.entity';
import { SocialTargetType } from '../targets/social-target-type';
import { TargetRegistry } from '../targets/target-registry';
import { Comment } from './comment.entity';
import {
  CommentableType,
  CommentAuthor,
  CommentView,
  CreateCommentDto,
  ListCommentsQueryDto,
} from './dto/comment.dto';

export const COMMENT_NOT_FOUND = 'Không tìm thấy bình luận';
const FALLBACK_AUTHOR: CommentAuthor = {
  id: null,
  fullName: 'Người dùng Artium',
  avatarUrl: null,
  sellerSlug: null,
};

@Injectable()
export class CommentsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly registry: TargetRegistry,
    private readonly outbox: OutboxService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Trang câu gốc: cũ trước mới sau. Câu gốc đã xóa chỉ hiện khi còn trả lời. */
  async list(
    q: ListCommentsQueryDto,
    viewer?: AuthUser,
  ): Promise<Page<CommentView>> {
    const info = await this.registry.require(
      this.ds.manager,
      q.targetType,
      q.targetId,
      viewer?.id,
    );
    const qb = this.ds
      .getRepository(Comment)
      .createQueryBuilder('c')
      .where('c.target_type = :t AND c.target_id = :id', {
        t: q.targetType,
        id: q.targetId,
      })
      .andWhere('c.parent_id IS NULL')
      .andWhere('(c.deleted_at IS NULL OR c.reply_count > 0)');
    const [total, rows] = await Promise.all([
      qb.clone().getCount(),
      qb
        .clone()
        .orderBy('c.created_at', 'ASC')
        .addOrderBy('c.id', 'ASC')
        .offset((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .getMany(),
    ]);
    const items = await this.toViews(rows, viewer, info.ownerId);
    return toPage(items, total, q);
  }

  async replies(
    id: string,
    q: PageQueryDto,
    viewer?: AuthUser,
  ): Promise<Page<CommentView>> {
    const root = await this.ds.getRepository(Comment).findOneBy({ id });
    if (!root || root.parentId) throw new NotFoundException(COMMENT_NOT_FOUND);
    const info = await this.registry.require(
      this.ds.manager,
      root.targetType,
      root.targetId,
      viewer?.id,
    );
    const where = { parentId: id, deletedAt: IsNull() };
    const repo = this.ds.getRepository(Comment);
    const [total, rows] = await Promise.all([
      repo.countBy(where),
      repo.find({
        where,
        order: { createdAt: 'ASC', id: 'ASC' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    const items = await this.toViews(rows, viewer, info.ownerId);
    return toPage(items, total, q);
  }

  async create(user: AuthUser, dto: CreateCommentDto): Promise<CommentView> {
    const created = await this.ds.transaction(async (m) => {
      const info = await this.registry.require(
        m,
        dto.targetType,
        dto.targetId,
        user.id,
      );

      let rootId: string | null = null;
      let replyRecipientId: string | null = null;
      let replyTargetId: string | null = null;
      if (dto.parentId) {
        const parent = await m.findOneBy(Comment, { id: dto.parentId });
        if (!parent || parent.deletedAt)
          throw new NotFoundException(COMMENT_NOT_FOUND);
        const root = parent.parentId
          ? await m.findOneBy(Comment, { id: parent.parentId })
          : parent;
        if (!root) throw new NotFoundException(COMMENT_NOT_FOUND);
        if (
          (root.targetType as string) !== dto.targetType ||
          root.targetId !== dto.targetId
        ) {
          throw new BadRequestException(
            'Bình luận được trả lời không thuộc đối tượng này',
          );
        }
        rootId = root.id;
        replyRecipientId = parent.userId;
        replyTargetId = parent.id;
      }

      const c = await m.save(
        m.create(Comment, {
          userId: user.id,
          targetType: dto.targetType as SocialTargetType,
          targetId: dto.targetId,
          targetOwnerId: info.ownerId,
          parentId: rootId,
          content: dto.content,
        }),
      );
      if (rootId) {
        await m.increment(Comment, { id: rootId }, 'replyCount', 1);
      }
      await this.syncCount(m, dto.targetType, dto.targetId, info.ownerId);
      await this.notifyComment(m, {
        actorId: user.id,
        commentId: c.id,
        targetType: dto.targetType,
        targetId: dto.targetId,
        targetOwnerId: info.ownerId,
        rootId,
        replyRecipientId,
        replyTargetId,
        content: dto.content,
      });
      return c;
    });
    const [view] = await this.toViews([created], user, created.targetOwnerId);
    return view;
  }

  async update(
    user: AuthUser,
    id: string,
    content: string,
  ): Promise<CommentView> {
    const updated = await this.ds.transaction(async (m) => {
      const c = await m.findOneBy(Comment, { id });
      if (!c || c.deletedAt) throw new NotFoundException(COMMENT_NOT_FOUND);
      if (c.userId !== user.id)
        throw new ForbiddenException('Bạn chỉ sửa được bình luận của mình');
      await this.registry.require(m, c.targetType, c.targetId, user.id);
      c.content = content;
      c.editedAt = new Date();
      return m.save(c);
    });
    const [view] = await this.toViews([updated], user, updated.targetOwnerId);
    return view;
  }

  /** Xóa mềm. Chủ đối tượng / tác giả được xóa, kể cả khi đối tượng đã bị gỡ. */
  async remove(user: AuthUser, id: string): Promise<void> {
    await this.ds.transaction(async (m) => {
      const c = await m.findOneBy(Comment, { id });
      if (!c || c.deletedAt) throw new NotFoundException(COMMENT_NOT_FOUND);
      if (c.userId !== user.id && c.targetOwnerId !== user.id)
        throw new ForbiddenException('Bạn không có quyền xóa bình luận này');
      c.deletedAt = new Date();
      await m.save(c);
      if (c.parentId) {
        await m.query(
          `UPDATE comments SET reply_count = GREATEST(reply_count - 1, 0) WHERE id = $1`,
          [c.parentId],
        );
      }
      await this.syncCount(m, c.targetType, c.targetId, c.targetOwnerId);
    });
  }

  /**
   * Quản trị viên gỡ bình luận vi phạm: xóa mềm + đánh dấu moderated_at, cập nhật số đếm.
   * Trả về bình luận (để báo cho tác giả) hoặc null nếu đã bị xóa trước đó.
   */
  async moderate(m: EntityManager, id: string): Promise<Comment | null> {
    const c = await m.findOne(Comment, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!c) throw new NotFoundException(COMMENT_NOT_FOUND);
    if (c.deletedAt) return null;
    c.deletedAt = new Date();
    c.moderatedAt = c.deletedAt;
    await m.save(c);
    if (c.parentId) {
      await m.query(
        `UPDATE comments SET reply_count = GREATEST(reply_count - 1, 0) WHERE id = $1`,
        [c.parentId],
      );
    }
    await this.syncCount(m, c.targetType, c.targetId, c.targetOwnerId);
    return c;
  }

  /** Đếm lại bình luận chưa xóa (tính cả trả lời), ghi vào đối tượng và outbox. */
  private async syncCount(
    m: EntityManager,
    targetType: string,
    targetId: string,
    targetOwnerId: string,
  ): Promise<void> {
    const count = await m.countBy(Comment, {
      targetType: targetType as SocialTargetType,
      targetId,
      deletedAt: IsNull(),
    });
    await this.registry.setCount(m, targetType, targetId, 'comments', count);
    await this.outbox.enqueue(m, {
      aggregateType: targetType,
      aggregateId: targetId,
      type: SocialEvents.CommentChanged,
      payload: {
        targetType: targetType as CommentableType,
        targetId,
        targetOwnerId,
        count,
      } satisfies SocialCountChangedPayload,
    });
  }

  private async notifyComment(
    m: EntityManager,
    input: {
      actorId: string;
      commentId: string;
      targetType: CommentableType;
      targetId: string;
      targetOwnerId: string;
      rootId: string | null;
      replyRecipientId: string | null;
      replyTargetId: string | null;
      content: string;
    },
  ): Promise<void> {
    const baseData: Record<string, unknown> = {
      commentId: input.commentId,
      ...(input.targetType === 'artwork'
        ? { artworkId: input.targetId }
        : { momentId: input.targetId }),
    };

    if (input.rootId && input.replyRecipientId) {
      if (input.replyRecipientId === input.actorId) return;
      const actor = await this.notifications.actorSummary(m, input.actorId);
      await this.notifications.create(m, {
        userId: input.replyRecipientId,
        actorId: input.actorId,
        type: NotificationTypes.CommentReplied,
        targetType: SocialTargetType.Comment,
        targetId: input.replyTargetId,
        title: `${actor.fullName} đã trả lời bình luận của bạn`,
        body: truncateSnippet(input.content),
        data: { ...baseData, parentId: input.rootId },
      });
      return;
    }

    if (input.targetOwnerId === input.actorId) return;
    const actor = await this.notifications.actorSummary(m, input.actorId);
    let title = `${actor.fullName} đã bình luận moment của bạn`;
    if (input.targetType === 'artwork') {
      const art = await m.findOne(ArtworkSummary, {
        where: { artworkId: input.targetId },
      });
      title = art?.title
        ? `${actor.fullName} đã bình luận tác phẩm "${art.title}"`
        : `${actor.fullName} đã bình luận tác phẩm của bạn`;
    }
    await this.notifications.create(m, {
      userId: input.targetOwnerId,
      actorId: input.actorId,
      type: NotificationTypes.CommentCreated,
      targetType: input.targetType,
      targetId: input.targetId,
      title,
      body: truncateSnippet(input.content),
      data: baseData,
    });
  }

  /** 1 query tác giả + 1 query like cho cả trang (không query từng dòng). */
  private async toViews(
    rows: Comment[],
    viewer: AuthUser | undefined,
    ownerIdHint?: string,
  ): Promise<CommentView[]> {
    if (rows.length === 0) return [];
    const authorIds = [...new Set(rows.map((r) => r.userId))];
    const [authors, liked] = await Promise.all([
      this.ds.getRepository(UserSummary).findBy({ userId: In(authorIds) }),
      this.likedIds(
        viewer?.id,
        rows.map((r) => r.id),
      ),
    ]);
    const byId = new Map(authors.map((u) => [u.userId, u]));
    return rows.map((r) => {
      const u = byId.get(r.userId);
      const deleted = r.deletedAt !== null;
      const ownerId = r.targetOwnerId ?? ownerIdHint;
      const isAuthor = !!viewer && viewer.id === r.userId;
      const isOwner = !!viewer && viewer.id === ownerId;
      return {
        id: r.id,
        author: u
          ? {
              id: u.userId,
              fullName: u.fullName,
              avatarUrl: u.avatarUrl,
              sellerSlug: u.sellerSlug,
            }
          : { ...FALLBACK_AUTHOR, id: r.userId },
        content: deleted ? null : r.content,
        parentId: r.parentId,
        replyCount: r.replyCount,
        likeCount: r.reactionCount,
        likedByMe: liked.has(r.id),
        createdAt: r.createdAt.toISOString(),
        editedAt: r.editedAt ? r.editedAt.toISOString() : null,
        deleted,
        canEdit: isAuthor && !deleted,
        canDelete: (isAuthor || isOwner) && !deleted,
      };
    });
  }

  /**
   * Bình luận nào viewer đã like. Bảng reactions thuộc issue 01 — chưa migrate thì coi như chưa like gì.
   */
  private async likedIds(
    userId: string | undefined,
    commentIds: string[],
  ): Promise<Set<string>> {
    if (!userId) return new Set();
    const [{ ok }] = await this.ds.query<{ ok: boolean }[]>(
      `SELECT to_regclass('public.reactions') IS NOT NULL AS ok`,
    );
    if (!ok) return new Set();
    const rows = await this.ds.query<{ target_id: string }[]>(
      `SELECT target_id FROM reactions
        WHERE user_id = $1 AND target_type = 'comment' AND target_id = ANY($2)`,
      [userId, commentIds],
    );
    return new Set(rows.map((r) => r.target_id));
  }
}
