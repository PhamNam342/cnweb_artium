/**
 * E2E theo dõi người dùng (issue 03): chạy trên social_db thật (SOCIAL_DATABASE_URL trong be/.env, đã migrate).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';

import { configureServiceApp, UserRole } from '@app/common';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { FollowsService } from '../src/follows/follows.service';
import { SocialModule } from '../src/social.module';
import { UserSummary } from '../src/summaries/user-summary.entity';

interface FollowActionBody {
  following: boolean;
  followerCount: number;
}
interface FollowStatsBody {
  followerCount: number;
  followingCount: number;
  isFollowing: boolean;
}
interface FollowUserBody {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  sellerSlug: string | null;
  isFollowing: boolean;
}
interface PageBody {
  items: FollowUserBody[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
interface TestUser {
  id: string;
  auth: string;
}

describe('Follows (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let followsService: FollowsService;
  const createdUserIds: string[] = [];

  let userA: TestUser;
  let userB: TestUser;
  let userC: TestUser;

  const makeUser = async (
    fullName: string,
    avatarUrl: string | null = null,
    sellerSlug: string | null = null,
  ): Promise<TestUser> => {
    const id = randomUUID();
    createdUserIds.push(id);
    await ds.getRepository(UserSummary).save({
      userId: id,
      fullName,
      avatarUrl,
      sellerSlug,
      updatedAt: new Date(),
    });
    const token = await jwt.signAsync({
      sub: id,
      email: `${id}@artium.test`,
      role: UserRole.Collector,
      ev: true,
    });
    return { id, auth: `Bearer ${token}` };
  };

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    followsService = app.get(FollowsService);
  });

  beforeEach(async () => {
    userA = await makeUser('Nguyễn Văn A', 'https://img.artium.vn/a.jpg');
    userB = await makeUser(
      'Trần Thị B',
      'https://img.artium.vn/b.jpg',
      'tran-b',
    );
    userC = await makeUser('Lê Minh C', 'https://img.artium.vn/c.jpg');
  });

  afterAll(async () => {
    if (createdUserIds.length) {
      await ds.query(
        `DELETE FROM follows WHERE follower_id = ANY($1) OR followee_id = ANY($1)`,
        [createdUserIds],
      );
      await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
        createdUserIds,
      ]);
    }
    await app.close();
  });

  it('chưa đăng nhập: POST 401, GET stats công khai 200', async () => {
    await http().post(`/api/follows/${userB.id}`).expect(401);
    const res = await http().get(`/api/follows/${userB.id}/stats`).expect(200);
    expect(res.body as FollowStatsBody).toEqual({
      followerCount: 0,
      followingCount: 0,
      isFollowing: false,
    });
  });

  it('A theo dõi B => followerCount: 1; theo dõi lại vẫn 200 và followerCount: 1', async () => {
    const first = (
      await http()
        .post(`/api/follows/${userB.id}`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as FollowActionBody;
    expect(first).toEqual({ following: true, followerCount: 1 });

    const again = (
      await http()
        .post(`/api/follows/${userB.id}`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as FollowActionBody;
    expect(again).toEqual({ following: true, followerCount: 1 });
  });

  it('tự theo dõi => 400; người không tồn tại => 404; id sai định dạng => 400', async () => {
    await http()
      .post(`/api/follows/${userA.id}`)
      .set('Authorization', userA.auth)
      .expect(400);

    await http()
      .post(`/api/follows/${randomUUID()}`)
      .set('Authorization', userA.auth)
      .expect(404);

    await http()
      .post('/api/follows/not-a-uuid')
      .set('Authorization', userA.auth)
      .expect(400);
  });

  it('A bỏ theo dõi B => followerCount: 0; bỏ lần nữa vẫn 200', async () => {
    await http()
      .post(`/api/follows/${userB.id}`)
      .set('Authorization', userA.auth)
      .expect(200);

    const removed = (
      await http()
        .delete(`/api/follows/${userB.id}`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as FollowActionBody;
    expect(removed).toEqual({ following: false, followerCount: 0 });

    const again = (
      await http()
        .delete(`/api/follows/${userB.id}`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as FollowActionBody;
    expect(again).toEqual({ following: false, followerCount: 0 });
  });

  it('stats(B): A xem => isFollowing true; khách => false; B xem mình => false', async () => {
    await http()
      .post(`/api/follows/${userB.id}`)
      .set('Authorization', userA.auth)
      .expect(200);

    const asA = (
      await http()
        .get(`/api/follows/${userB.id}/stats`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as FollowStatsBody;
    expect(asA).toEqual({
      followerCount: 1,
      followingCount: 0,
      isFollowing: true,
    });

    const asGuest = (
      await http().get(`/api/follows/${userB.id}/stats`).expect(200)
    ).body as FollowStatsBody;
    expect(asGuest.isFollowing).toBe(false);

    const asSelf = (
      await http()
        .get(`/api/follows/${userB.id}/stats`)
        .set('Authorization', userB.auth)
        .expect(200)
    ).body as FollowStatsBody;
    expect(asSelf.isFollowing).toBe(false);
  });

  it('A và C theo dõi B: followers(B) trả C trước A, có fullName/avatarUrl và isFollowing đúng theo viewer', async () => {
    await ds.query(
      `INSERT INTO follows (follower_id, followee_id, created_at)
       VALUES ($1, $2, now() - interval '10 minutes'),
              ($3, $2, now() - interval '1 minute')`,
      [userA.id, userB.id, userC.id],
    );

    const asA0 = (
      await http()
        .get(`/api/follows/${userB.id}/followers`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as PageBody;
    expect(asA0.items.map((u) => u.id)).toEqual([userC.id, userA.id]);
    expect(asA0.items[0]).toMatchObject({
      id: userC.id,
      fullName: 'Lê Minh C',
      avatarUrl: 'https://img.artium.vn/c.jpg',
      isFollowing: false,
    });

    // A theo dõi C => khi A xem followers(B), C có isFollowing: true
    await http()
      .post(`/api/follows/${userC.id}`)
      .set('Authorization', userA.auth)
      .expect(200);

    const asA1 = (
      await http()
        .get(`/api/follows/${userB.id}/followers`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as PageBody;
    expect(asA1.items[0].isFollowing).toBe(true);
    expect(asA1.items[1].isFollowing).toBe(false);

    // Kiểm tra following(A) và helper followeeIds(A)
    const followingA = (
      await http()
        .get(`/api/follows/${userA.id}/following`)
        .set('Authorization', userA.auth)
        .expect(200)
    ).body as PageBody;
    expect(followingA.total).toBe(2);
    const ids = await followsService.followeeIds(userA.id);
    expect(ids.sort()).toEqual([userB.id, userC.id].sort());
  });

  it('phân trang pageSize=1 => total: 2, mỗi trang 1 dòng', async () => {
    await ds.query(
      `INSERT INTO follows (follower_id, followee_id, created_at)
       VALUES ($1, $2, now() - interval '10 minutes'),
              ($3, $2, now() - interval '1 minute')`,
      [userA.id, userB.id, userC.id],
    );

    const p1 = (
      await http()
        .get(`/api/follows/${userB.id}/followers?page=1&pageSize=1`)
        .expect(200)
    ).body as PageBody;
    const p2 = (
      await http()
        .get(`/api/follows/${userB.id}/followers?page=2&pageSize=1`)
        .expect(200)
    ).body as PageBody;

    expect(p1.total).toBe(2);
    expect(p1.totalPages).toBe(2);
    expect(p1.items.map((u) => u.id)).toEqual([userC.id]);
    expect(p2.items.map((u) => u.id)).toEqual([userA.id]);
  });

  it('chèn thẳng tự theo dõi bằng SQL => vi phạm ràng buộc CHECK chk_follows_not_self', async () => {
    await expect(
      ds.query(
        `INSERT INTO follows (follower_id, followee_id) VALUES ($1, $1)`,
        [userA.id],
      ),
    ).rejects.toThrow(/chk_follows_not_self/);
  });
});
