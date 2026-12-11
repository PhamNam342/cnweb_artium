/**
 * E2E báo cáo vi phạm + kiểm duyệt (social): gửi báo cáo (chặn tự báo cáo, trùng thì trả lại),
 * admin xem gộp theo đối tượng, ẩn sự kiện / gỡ bình luận / bỏ qua, thông báo cho các bên,
 * người tổ chức bị khóa => sự kiện ẩn khỏi công khai.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';

import { configureServiceApp, UserRole } from '@app/common';
import { IdentityEvents } from '@app/contracts';
import { MailService } from '@app/mail';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SocialModule } from '../src/social.module';
import { UserSummaryConsumer } from '../src/summaries/user-summary.consumer';

interface GroupBody {
  targetType: string;
  targetId: string;
  reportCount: number;
  reasons: Record<string, number>;
  status: string;
  resolution: string | null;
  target: {
    title: string;
    hidden: boolean;
    exists: boolean;
    owner: { id: string } | null;
  };
}
interface PageBody<T> {
  items: T[];
  total: number;
}

describe('Reports & moderation (e2e, social)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const stamp = Date.now();
  const users: { id: string; role: UserRole; name: string }[] = [];
  const artworkIds: string[] = [];
  const http = () => request(app.getHttpServer());
  const tokens = new Map<string, string>();
  const t = (u: { id: string }) => ({
    Authorization: `Bearer ${tokens.get(u.id)}`,
  });

  const mk = async (role: UserRole, name: string) => {
    const u = { id: randomUUID(), role, name };
    users.push(u);
    await ds.query(
      `INSERT INTO user_summaries (user_id, full_name, avatar_url, email, seller_slug, updated_at)
       VALUES ($1, $2, NULL, $3, $4, now())`,
      [
        u.id,
        name,
        `${u.id}@t.test`,
        role === UserRole.Seller ? `${name}-${stamp}` : null,
      ],
    );
    tokens.set(
      u.id,
      jwt.sign({ sub: u.id, email: `${u.id}@t.test`, role, ev: true }),
    );
    return u;
  };
  const artwork = async (sellerId: string) => {
    const id = randomUUID();
    artworkIds.push(id);
    await ds.query(
      `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, is_public, updated_at)
       VALUES ($1, $2, 'Tranh bị báo cáo', NULL, true, now())`,
      [id, sellerId],
    );
    return id;
  };
  const event = async (org: { id: string }) => {
    const ev = (
      await http()
        .post('/api/events')
        .set(t(org))
        .send({
          title: `Triển lãm ${stamp}`,
          type: 'exhibition',
          startsAt: new Date(Date.now() + 3 * 864e5).toISOString(),
          endsAt: new Date(Date.now() + 4 * 864e5).toISOString(),
          location: { mode: 'online', url: 'https://meet.test/x' },
        })
        .expect(201)
    ).body as { id: string };
    await http().post(`/api/events/${ev.id}/publish`).set(t(org)).expect(200);
    return ev.id;
  };
  const report = (
    u: { id: string },
    targetType: string,
    targetId: string,
    reason = 'spam',
    note?: string,
  ) =>
    http()
      .post('/api/reports')
      .set(t(u))
      .send({ targetType, targetId, reason, ...(note ? { note } : {}) });
  const notes = (userId: string, type: string) =>
    ds.query<{ title: string; body: string | null }[]>(
      `SELECT title, body FROM notifications WHERE user_id = $1 AND type = $2 ORDER BY created_at`,
      [userId, type],
    );

  let admin: { id: string };
  let artist: { id: string };
  let a: { id: string };
  let b: { id: string };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    jest.spyOn(app.get(MailService), 'send').mockResolvedValue();
    admin = await mk(UserRole.Admin, 'QuanTri');
    artist = await mk(UserRole.Seller, 'NgheSi');
    a = await mk(UserRole.Collector, 'An');
    b = await mk(UserRole.Collector, 'Binh');
  });

  afterAll(async () => {
    const ids = users.map((u) => u.id);
    await ds.query(`DELETE FROM reports WHERE reporter_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM comments WHERE user_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [
      artworkIds,
    ]);
    await ds.query(
      `DELETE FROM outbox WHERE aggregate_id IN (SELECT id FROM events WHERE organizer_id = ANY($1))`,
      [ids],
    );
    await ds.query(`DELETE FROM events WHERE organizer_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`, [
      artworkIds,
    ]);
    await ds.query(`DELETE FROM notifications WHERE user_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [ids]);
    await app.close();
  });

  it('gửi báo cáo: kiểm tra đối tượng, chặn tự báo cáo, trùng thì trả lại báo cáo cũ', async () => {
    const art = await artwork(artist.id);
    await http()
      .post('/api/reports')
      .send({ targetType: 'artwork', targetId: art, reason: 'spam' })
      .expect(401);
    await report(artist, 'artwork', art).expect(400);
    await report(a, 'artwork', randomUUID()).expect(404);
    await report(a, 'artwork', art, 'bad').expect(400);
    await report(a, 'moment', art).expect(400);
    const first = (
      await report(a, 'artwork', art, 'copyright', 'Chép tranh của tôi').expect(
        200,
      )
    ).body as { id: string; duplicate: boolean };
    expect(first.duplicate).toBe(false);
    const again = (await report(a, 'artwork', art, 'spam').expect(200))
      .body as {
      id: string;
      duplicate: boolean;
    };
    expect(again).toEqual({ id: first.id, status: 'open', duplicate: true });
    await report(b, 'artwork', art, 'copyright').expect(200);
    await report(a, 'user', artist.id, 'scam').expect(200);
    await report(a, 'user', a.id, 'scam').expect(400);
  });

  it('admin xem báo cáo gộp theo đối tượng, xử lý tác phẩm (đã ẩn ở catalog) → báo người báo cáo + nghệ sĩ', async () => {
    await http().get('/api/admin/reports').set(t(a)).expect(403);
    const list = (
      await http()
        .get('/api/admin/reports?targetType=artwork&pageSize=50')
        .set(t(admin))
        .expect(200)
    ).body as PageBody<GroupBody>;
    const g = list.items.find((x) => x.target.owner?.id === artist.id)!;
    expect(g).toMatchObject({
      targetType: 'artwork',
      reportCount: 2,
      reasons: { copyright: 2 },
      status: 'open',
      target: { title: 'Tranh bị báo cáo', hidden: false, exists: true },
    });
    const detail = (
      await http()
        .get(`/api/admin/reports/artwork/${g.targetId}`)
        .set(t(admin))
        .expect(200)
    ).body as {
      reports: { note: string | null; reporter: { fullName: string } | null }[];
    };
    expect(detail.reports).toHaveLength(2);
    expect(detail.reports.map((r) => r.note)).toContain('Chép tranh của tôi');

    // Catalog đã ẩn tác phẩm (is_public=false qua event) — ở đây xử lý báo cáo
    await ds.query(
      `UPDATE artwork_summaries SET is_public = false WHERE artwork_id = $1`,
      [g.targetId],
    );
    const res = await http()
      .post('/api/admin/reports/resolve')
      .set(t(admin))
      .send({
        targetType: 'artwork',
        targetId: g.targetId,
        resolution: 'content_hidden',
        note: 'Vi phạm bản quyền',
      })
      .expect(200);
    expect(res.body).toEqual({ resolved: 2 });
    expect((await notes(a.id, 'report.resolved'))[0].title).toContain(
      'đã được xử lý',
    );
    expect(await notes(b.id, 'report.resolved')).toHaveLength(1);
    const owner = await notes(artist.id, 'moderation.content_hidden');
    expect(owner[0]).toMatchObject({
      title: 'Tác phẩm "Tranh bị báo cáo" đã bị ẩn',
    });
    expect(owner[0].body).toContain('Vi phạm bản quyền');

    const resolved = (
      await http()
        .get('/api/admin/reports?status=resolved&targetType=artwork')
        .set(t(admin))
        .expect(200)
    ).body as PageBody<GroupBody>;
    expect(resolved.items.find((x) => x.targetId === g.targetId)).toMatchObject(
      {
        resolution: 'content_hidden',
        target: { hidden: true },
      },
    );
    // Báo cáo lại sau khi đã ẩn => không tìm thấy (không còn công khai)
    await report(b, 'artwork', g.targetId).expect(404);
  });

  it('ẩn sự kiện qua báo cáo: biến mất khỏi công khai, người tổ chức thấy lý do; hiện lại được', async () => {
    const id = await event(artist);
    await report(a, 'event', id, 'scam', 'Thu tiền không tổ chức').expect(200);
    await http()
      .post('/api/admin/reports/resolve')
      .set(t(admin))
      .send({ targetType: 'user', targetId: id, resolution: 'content_hidden' })
      .expect(400);
    await http()
      .post('/api/admin/reports/resolve')
      .set(t(admin))
      .send({
        targetType: 'event',
        targetId: id,
        resolution: 'content_hidden',
        note: 'Lừa đảo',
      })
      .expect(200);
    await http().get(`/api/events/${id}`).expect(404);
    await http().get(`/api/events/${id}`).set(t(a)).expect(404);
    const listed = (
      await http().get(`/api/events?organizerId=${artist.id}`).expect(200)
    ).body as PageBody<{ id: string }>;
    expect(listed.items.map((e) => e.id)).not.toContain(id);
    const mine = (
      await http().get(`/api/events/${id}`).set(t(artist)).expect(200)
    ).body as { moderation: { reason: string } | null };
    expect(mine.moderation).toMatchObject({ reason: 'Lừa đảo' });
    await http()
      .post(`/api/events/${id}/register`)
      .set(t(b))
      .send({})
      .expect(404);
    await http()
      .post(`/api/events/${id}/invites`)
      .set(t(artist))
      .send({ recipients: [{ email: `x-${stamp}@k.test` }] })
      .expect(400);
    expect(
      (await notes(artist.id, 'moderation.content_hidden')).map((n) => n.title),
    ).toContain(`Sự kiện "Triển lãm ${stamp}" đã bị ẩn`);

    await http()
      .patch(`/api/admin/content/events/${id}`)
      .set(t(admin))
      .send({ hidden: true })
      .expect(400);
    const shown = await http()
      .patch(`/api/admin/content/events/${id}`)
      .set(t(admin))
      .send({ hidden: false })
      .expect(200);
    expect(shown.body).toMatchObject({ hidden: false });
    await http().get(`/api/events/${id}`).expect(200);
  });

  it('gỡ bình luận qua báo cáo: bình luận thành "đã xóa", số đếm giảm, tác giả được báo', async () => {
    const art = await artwork(artist.id);
    const c = (
      await http()
        .post('/api/comments')
        .set(t(b))
        .send({
          targetType: 'artwork',
          targetId: art,
          content: 'Mua hàng giá rẻ tại spam.vn',
        })
        .expect(201)
    ).body as { id: string };
    await report(a, 'comment', c.id, 'spam').expect(200);
    const g = (
      (
        await http()
          .get('/api/admin/reports?targetType=comment')
          .set(t(admin))
          .expect(200)
      ).body as PageBody<GroupBody>
    ).items.find((x) => x.targetId === c.id)!;
    expect(g.target.title).toBe('Mua hàng giá rẻ tại spam.vn');
    await http()
      .post('/api/admin/reports/resolve')
      .set(t(admin))
      .send({
        targetType: 'comment',
        targetId: c.id,
        resolution: 'content_hidden',
        note: 'Spam',
      })
      .expect(200);
    const comments = (
      await http()
        .get(`/api/comments?targetType=artwork&targetId=${art}`)
        .expect(200)
    ).body as PageBody<{
      id: string;
      deleted: boolean;
      content: string | null;
    }>;
    // Không có trả lời => biến mất khỏi danh sách (giống khi tác giả tự xóa)
    expect(comments.items.map((x) => x.id)).not.toContain(c.id);
    // Số bình luận của tác phẩm do catalog giữ: social phát lại count = 0
    const [changed] = await ds.query<{ payload: { count: number } }[]>(
      `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = 'social.comment.changed'
        ORDER BY created_at DESC LIMIT 1`,
      [art],
    );
    expect(changed.payload.count).toBe(0);
    expect((await notes(b.id, 'moderation.content_hidden'))[0].title).toBe(
      'Bình luận của bạn đã bị gỡ',
    );
  });

  it('bỏ qua báo cáo; người tổ chức bị khóa => sự kiện ẩn; thống kê', async () => {
    await http()
      .post('/api/admin/reports/resolve')
      .set(t(admin))
      .send({
        targetType: 'user',
        targetId: artist.id,
        resolution: 'no_action',
      })
      .expect(200);
    const dismissed = (await notes(a.id, 'report.resolved')).at(-1)!;
    expect(dismissed.body).toContain('chưa vi phạm');

    const id = await event(artist);
    await app.get(UserSummaryConsumer).handle({
      id: randomUUID(),
      type: IdentityEvents.UserUpdated,
      source: 'identity',
      occurredAt: new Date().toISOString(),
      payload: {
        userId: artist.id,
        email: `${artist.id}@t.test`,
        fullName: 'NgheSi',
        avatarUrl: null,
        role: 'seller',
        status: 'suspended',
      },
    });
    await http().get(`/api/events/${id}`).expect(404);
    await http().get(`/api/events/${id}`).set(t(admin)).expect(200);

    const s = (
      await http()
        .get('/api/admin/reports/stats?days=7')
        .set(t(admin))
        .expect(200)
    ).body as {
      open: number;
      resolvedInPeriod: number;
      dismissedInPeriod: number;
      events: { newInPeriod: number };
    };
    expect(s.resolvedInPeriod).toBeGreaterThanOrEqual(4);
    expect(s.dismissedInPeriod).toBeGreaterThanOrEqual(1);
    expect(s.events.newInPeriod).toBeGreaterThanOrEqual(2);
  });
});
