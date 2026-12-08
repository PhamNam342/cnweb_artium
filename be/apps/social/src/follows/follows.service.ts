import { AuthUser, Page, PageQueryDto, toPage } from '@app/common';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  ObjectLiteral,
  SelectQueryBuilder,
} from 'typeorm';
import { NotificationTypes } from '../notifications/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { UserSummary } from '../summaries/user-summary.entity';
import {
  FollowActionView,
  FollowStatsView,
  FollowUserView,
} from './dto/follow.dto';
import { Follow } from './follow.entity';

const FALLBACK_NAME = 'Người dùng Artium';

interface FollowListRow {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  seller_slug: string | null;
}

@Injectable()
export class FollowsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  async follow(me: AuthUser, userId: string): Promise<FollowActionView> {
    if (me.id === userId) {
      throw new BadRequestException('Bạn không thể tự theo dõi mình');
    }
    const followerCount = await this.ds.transaction(async (m) => {
      const target = await m.findOneBy(UserSummary, { userId });
      if (!target) {
        throw new NotFoundException('Không tìm thấy người dùng');
      }
      const inserted = await m.query<{ follower_id: string }[]>(
        `INSERT INTO follows (follower_id, followee_id)
         VALUES ($1, $2)
         ON CONFLICT (follower_id, followee_id) DO NOTHING
         RETURNING follower_id`,
        [me.id, userId],
      );
      if (inserted.length) {
        const actor = await this.notifications.actorSummary(m, me.id);
        await this.notifications.create(m, {
          userId,
          actorId: me.id,
          type: NotificationTypes.Followed,
          targetType: 'user',
          targetId: userId,
          title: `${actor.fullName} đã bắt đầu theo dõi bạn`,
          data: {
            actorId: me.id,
            ...(actor.sellerSlug ? { sellerSlug: actor.sellerSlug } : {}),
          },
        });
      }
      return this.countFollowers(userId, m);
    });
    return { following: true, followerCount };
  }

  async unfollow(me: AuthUser, userId: string): Promise<FollowActionView> {
    await this.ds.query(
      `DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2`,
      [me.id, userId],
    );
    const followerCount = await this.countFollowers(userId);
    return { following: false, followerCount };
  }

  async stats(userId: string, viewer?: AuthUser): Promise<FollowStatsView> {
    const viewerId = viewer?.id ?? null;
    const [row] = await this.ds.query<
      {
        follower_count: number;
        following_count: number;
        is_following: boolean;
      }[]
    >(
      `SELECT
         (SELECT COUNT(*)::int FROM follows WHERE followee_id = $1) AS follower_count,
         (SELECT COUNT(*)::int FROM follows WHERE follower_id = $1) AS following_count,
         CASE
           WHEN $2::uuid IS NOT NULL AND $2::uuid <> $1
             THEN EXISTS (SELECT 1 FROM follows WHERE follower_id = $2 AND followee_id = $1)
           ELSE false
         END AS is_following`,
      [userId, viewerId],
    );
    return {
      followerCount: row.follower_count,
      followingCount: row.following_count,
      isFollowing: row.is_following,
    };
  }

  async followers(
    userId: string,
    q: PageQueryDto,
    viewer?: AuthUser,
  ): Promise<Page<FollowUserView>> {
    return this.listUsers('followers', userId, q, viewer);
  }

  async following(
    userId: string,
    q: PageQueryDto,
    viewer?: AuthUser,
  ): Promise<Page<FollowUserView>> {
    return this.listUsers('following', userId, q, viewer);
  }

  /** Danh sách id những người `me` đang theo dõi (dùng cho feed moment). */
  async followeeIds(me: string): Promise<string[]> {
    const rows = await this.ds.query<{ followee_id: string }[]>(
      `SELECT followee_id FROM follows WHERE follower_id = $1`,
      [me],
    );
    return rows.map((r) => r.followee_id);
  }

  /**
   * Subquery lọc những người `me` đang theo dõi:
   *   `qb.andWhere(\`m.user_id IN (\${follows.followeeIdsSubquery(qb, 'me')})\`, { me })`
   */
  followeeIdsSubquery<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    meParam = 'me',
  ): string {
    return qb
      .subQuery()
      .select('f.followee_id')
      .from(Follow, 'f')
      .where(`f.follower_id = :${meParam}`)
      .getQuery();
  }

  private async countFollowers(
    userId: string,
    m: EntityManager = this.ds.manager,
  ): Promise<number> {
    const [row] = await m.query<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count FROM follows WHERE followee_id = $1`,
      [userId],
    );
    return row.count;
  }

  private async listUsers(
    kind: 'followers' | 'following',
    userId: string,
    q: PageQueryDto,
    viewer?: AuthUser,
  ): Promise<Page<FollowUserView>> {
    const filterCol = kind === 'followers' ? 'followee_id' : 'follower_id';
    const targetCol = kind === 'followers' ? 'follower_id' : 'followee_id';

    const [countRows, rows] = await Promise.all([
      this.ds.query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM follows WHERE ${filterCol} = $1`,
        [userId],
      ),
      this.ds.query<FollowListRow[]>(
        `SELECT f.${targetCol} AS user_id, u.full_name, u.avatar_url, u.seller_slug
           FROM follows f
           LEFT JOIN user_summaries u ON u.user_id = f.${targetCol}
          WHERE f.${filterCol} = $1
          ORDER BY f.created_at DESC, f.${targetCol} ASC
          OFFSET $2 LIMIT $3`,
        [userId, (q.page - 1) * q.pageSize, q.pageSize],
      ),
    ]);

    const total = countRows[0].count;
    if (rows.length === 0) return toPage([], total, q);

    const followingSet = await this.viewerFollowingSet(
      viewer?.id,
      rows.map((r) => r.user_id),
    );
    const items: FollowUserView[] = rows.map((r) => ({
      id: r.user_id,
      fullName: r.full_name ?? FALLBACK_NAME,
      avatarUrl: r.avatar_url,
      sellerSlug: r.seller_slug,
      isFollowing: followingSet.has(r.user_id),
    }));
    return toPage(items, total, q);
  }

  private async viewerFollowingSet(
    viewerId: string | undefined,
    ids: string[],
  ): Promise<Set<string>> {
    if (!viewerId || ids.length === 0) return new Set();
    const rows = await this.ds.query<{ followee_id: string }[]>(
      `SELECT followee_id FROM follows
        WHERE follower_id = $1 AND followee_id = ANY($2)`,
      [viewerId, ids],
    );
    return new Set(rows.map((r) => r.followee_id));
  }
}
