import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const TZ = 'Asia/Ho_Chi_Minh';
const PERIOD_START = `(((now() AT TIME ZONE $3)::date - ($2::int - 1))::timestamp AT TIME ZONE $3)`;

export interface SellerSocialStats {
  days: number;
  followers: number;
  newFollowers: number;
  dailyFollowers: { date: string; followers: number }[];
  /** Lượt đăng ký (tính cả khách đi kèm) mới trong kỳ, mọi sự kiện của người tổ chức. */
  registrations: number;
  upcomingEvents: {
    id: string;
    title: string;
    startsAt: string;
    registeredCount: number;
    capacity: number | null;
  }[];
}

/** Người theo dõi + sự kiện cho trang Summary của nghệ sĩ. Gateway: /api/social-stats. */
@Injectable()
export class SocialStatsService {
  constructor(private readonly ds: DataSource) {}

  async mine(userId: string, days = 30): Promise<SellerSocialStats> {
    const [f] = await this.ds.query<{ total: number; fresh: number }[]>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE created_at >= ${PERIOD_START})::int AS fresh
         FROM follows WHERE followee_id = $1`,
      [userId, days, TZ],
    );
    const daily = await this.ds.query<{ date: string; followers: number }[]>(
      `SELECT to_char(g.d, 'YYYY-MM-DD') AS date, count(f.follower_id)::int AS followers
         FROM generate_series(
                (now() AT TIME ZONE $3)::date - ($2::int - 1),
                (now() AT TIME ZONE $3)::date,
                interval '1 day') AS g(d)
         LEFT JOIN follows f ON f.followee_id = $1 AND (f.created_at AT TIME ZONE $3)::date = g.d
        GROUP BY g.d ORDER BY g.d`,
      [userId, days, TZ],
    );
    const [r] = await this.ds.query<{ n: number }[]>(
      `SELECT COALESCE(SUM(r.guest_count), 0)::int AS n
         FROM event_registrations r JOIN events e ON e.id = r.event_id
        WHERE e.organizer_id = $1 AND r.status = 'registered' AND r.created_at >= ${PERIOD_START}`,
      [userId, days, TZ],
    );
    const upcoming = await this.ds.query<
      {
        id: string;
        title: string;
        starts_at: Date;
        registered_count: number;
        capacity: number | null;
      }[]
    >(
      `SELECT id, title, starts_at, registered_count, capacity FROM events
        WHERE organizer_id = $1 AND status = 'published' AND ends_at > now()
        ORDER BY starts_at ASC LIMIT 5`,
      [userId],
    );
    return {
      days,
      followers: f.total,
      newFollowers: f.fresh,
      dailyFollowers: daily,
      registrations: r.n,
      upcomingEvents: upcoming.map((e) => ({
        id: e.id,
        title: e.title,
        startsAt: new Date(e.starts_at).toISOString(),
        registeredCount: e.registered_count,
        capacity: e.capacity,
      })),
    };
  }
}
