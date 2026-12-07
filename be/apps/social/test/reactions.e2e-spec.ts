/**
 * E2E like / "tym" (issue 01): tác phẩm, moment, bình luận. Chạy trên social_db thật (đã migrate).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';

import { configureServiceApp, UserRole } from '@app/common';
import { SocialEvents } from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SocialModule } from '../src/social.module';
import { ArtworkSummary } from '../src/summaries/artwork-summary.entity';
import { UserSummary } from '../src/summaries/user-summary.entity';

interface State {
  liked: boolean;
  count: number;
}

describe('Reactions (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const userIds: string[] = [];
  const targetIds: string[] = [];

  const http = () => request(app.getHttpServer());
  const newUser = async () => {
    const id = randomUUID();
    userIds.push(id);
    await ds.getRepository(UserSummary).save({
      userId: id,
      fullName: 'Người thử tym',
      avatarUrl: null,
      sellerSlug: null,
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
  const newArtwork = async (sellerId: string, isPublic = true) => {
    const id = randomUUID();
    targetIds.push(id);
    await ds.getRepository(ArtworkSummary).save({
      artworkId: id,
      sellerId,
      title: 'Tác phẩm thử tym',
      coverImageUrl: null,
      isPublic,
      updatedAt: new Date(),
    });
    return id;
  };
  const newMoment = async (userId: string, expiresInMin = 60) => {
    const [{ id }] = await ds.query<{ id: string }[]>(
      `INSERT INTO moments (user_id, media_url, media_public_id, media_type, thumbnail_url, expires_at)
       VALUES ($1, 'https://x/m.jpg', 'm', 'image', 'https://x/t.jpg', now() + make_interval(mins => $2))
       RETURNING id`,
      [userId, expiresInMin],
    );
    targetIds.push(id);
    return id;
  };
  const like = (auth: string, type: string, id: string) =>
    http().put(`/api/reactions/${type}/${id}`).set('Authorization', auth);
  const unlike = (auth: string, type: string, id: string) =>
    http().delete(`/api/reactions/${type}/${id}`).set('Authorization', auth);
  const events = (id: string) =>
    ds.query<{ payload: { count: number; targetOwnerId: string } }[]>(
      `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = $2 ORDER BY created_at, id`,
      [id, SocialEvents.ReactionChanged],
    );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    if (targetIds.length) {
      await ds.query(`DELETE FROM reactions WHERE target_id = ANY($1)`, [
        targetIds,
      ]);
      await ds.query(`DELETE FROM comments WHERE target_id = ANY($1)`, [
        targetIds,
      ]);
      await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [
        targetIds,
      ]);
      await ds.query(`DELETE FROM moments WHERE id = ANY($1)`, [targetIds]);
      await ds.query(
        `DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`,
        [targetIds],
      );
    }
    if (userIds.length) {
      await ds.query(`DELETE FROM reactions WHERE user_id = ANY($1)`, [
        userIds,
      ]);
      await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
        userIds,
      ]);
    }
    await app.close();
  });

  it('tym tác phẩm: đếm đúng, tym trùng không tăng, có event mang số mới', async () => {
    const owner = await newUser();
    const a = await newUser();
    const b = await newUser();
    const art = await newArtwork(owner.id);

    await http().put(`/api/reactions/artwork/${art}`).expect(401);
    expect((await like(a.auth, 'artwork', art).expect(200)).body).toEqual({
      liked: true,
      count: 1,
    });
    expect((await like(b.auth, 'artwork', art).expect(200)).body).toEqual({
      liked: true,
      count: 2,
    });
    expect((await like(a.auth, 'artwork', art).expect(200)).body).toEqual({
      liked: true,
      count: 2,
    });
    const ev = await events(art);
    expect(ev.map((e) => e.payload.count)).toEqual([1, 2]);
    expect(ev[0].payload.targetOwnerId).toBe(owner.id);

    expect((await unlike(a.auth, 'artwork', art).expect(200)).body).toEqual({
      liked: false,
      count: 1,
    });
    // bỏ tym khi chưa tym: 200, không ghi thêm event
    await unlike(a.auth, 'artwork', art).expect(200);
    expect((await events(art)).map((e) => e.payload.count)).toEqual([1, 2, 1]);

    const pub = (await http().get(`/api/reactions/artwork/${art}`).expect(200))
      .body as State;
    expect(pub).toEqual({ liked: false, count: 1 });
    const mine = (
      await http()
        .get(`/api/reactions/artwork/${art}`)
        .set('Authorization', b.auth)
        .expect(200)
    ).body as State;
    expect(mine).toEqual({ liked: true, count: 1 });
  });

  it('tác phẩm nháp => 404; loại lạ / id sai => 400; tác phẩm bị gỡ vẫn bỏ tym được', async () => {
    const owner = await newUser();
    const u = await newUser();
    const draft = await newArtwork(owner.id, false);
    await like(u.auth, 'artwork', draft).expect(404);
    await like(u.auth, 'moodboard', draft).expect(400);
    await like(u.auth, 'artwork', 'abc').expect(400);

    const art = await newArtwork(owner.id);
    await like(u.auth, 'artwork', art).expect(200);
    await ds.query(
      `UPDATE artwork_summaries SET is_public = false WHERE artwork_id = $1`,
      [art],
    );
    expect((await unlike(u.auth, 'artwork', art).expect(200)).body).toEqual({
      liked: false,
      count: 0,
    });
  });

  it('status nhiều id trong 1 lần', async () => {
    const owner = await newUser();
    const u = await newUser();
    const a1 = await newArtwork(owner.id);
    const a2 = await newArtwork(owner.id);
    await like(u.auth, 'artwork', a1).expect(200);
    const missing = randomUUID();
    const res = await http()
      .post('/api/reactions/status')
      .set('Authorization', u.auth)
      .send({ targetType: 'artwork', ids: [a1, a2, missing] })
      .expect(200);
    expect(res.body).toEqual({
      [a1]: { liked: true, count: 1 },
      [a2]: { liked: false, count: 0 },
      [missing]: { liked: false, count: 0 },
    });
    await http()
      .post('/api/reactions/status')
      .send({
        targetType: 'artwork',
        ids: Array.from({ length: 101 }, () => randomUUID()),
      })
      .expect(400);
  });

  it('moment (feed): tym + bình luận cập nhật số đếm trên moment; hết hạn thì người khác không tym được', async () => {
    const owner = await newUser();
    const u = await newUser();
    const m = await newMoment(owner.id);
    expect((await like(u.auth, 'moment', m).expect(200)).body).toEqual({
      liked: true,
      count: 1,
    });
    await http()
      .post('/api/comments')
      .set('Authorization', u.auth)
      .send({ targetType: 'moment', targetId: m, content: 'Đẹp quá!' })
      .expect(201);
    const [row] = await ds.query<
      { reaction_count: number; comment_count: number }[]
    >(`SELECT reaction_count, comment_count FROM moments WHERE id = $1`, [m]);
    expect(row).toEqual({ reaction_count: 1, comment_count: 1 });

    const expired = await newMoment(owner.id, -5);
    await like(u.auth, 'moment', expired).expect(404);
    await like(owner.auth, 'moment', expired).expect(200);
  });

  it('tym bình luận: comments.reaction_count và likedByMe', async () => {
    const owner = await newUser();
    const u = await newUser();
    const art = await newArtwork(owner.id);
    const c = (
      await http()
        .post('/api/comments')
        .set('Authorization', owner.auth)
        .send({ targetType: 'artwork', targetId: art, content: 'Cảm ơn!' })
        .expect(201)
    ).body as { id: string };
    targetIds.push(c.id);
    await like(u.auth, 'comment', c.id).expect(200);
    const list = await http()
      .get(`/api/comments?targetType=artwork&targetId=${art}`)
      .set('Authorization', u.auth)
      .expect(200);
    expect(
      (list.body as { items: { likeCount: number; likedByMe: boolean }[] })
        .items[0],
    ).toMatchObject({ likeCount: 1, likedByMe: true });
  });
});
