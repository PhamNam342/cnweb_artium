/**
 * E2E Sự kiện: tạo / đăng / hủy, đăng ký với giới hạn chỗ + danh sách chờ,
 * tác phẩm trưng bày, thông báo. Chạy trên social_db thật.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';
process.env.CLOUDINARY_FOLDER = 'artium';

import { configureServiceApp, UserRole } from '@app/common';
import { CloudinaryService } from '@app/storage';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SocialModule } from '../src/social.module';

interface EventBody {
  id: string;
  title: string;
  status: string;
  phase: string;
  capacity: number | null;
  registeredCount: number;
  seatsLeft: number | null;
  waitlistCount: number;
  registrationOpen: boolean;
  coverImageUrl: string | null;
  location: Record<string, unknown>;
  organizer: { id: string; fullName: string; sellerSlug: string | null };
  artworks: { id: string; title: string; isFeatured: boolean }[];
  myRegistration: {
    status: string;
    guestCount: number;
    waitlistPosition: number | null;
  } | null;
  isOrganizer: boolean;
}
interface PageBody<T> {
  items: T[];
  total: number;
}
interface RegistrationBody {
  id: string;
  user: { id: string; fullName: string } | null;
  guestCount: number;
  status: string;
  waitlistPosition: number | null;
}

const DAY = 24 * 3600 * 1000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

describe('Events (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const destroyed: string[] = [];

  const mk = (role: UserRole, name: string) => ({
    id: randomUUID(),
    email: `${name}-${Date.now()}@artium.test`,
    role,
    name,
  });
  const org = mk(UserRole.Seller, 'Lan');
  const rival = mk(UserRole.Seller, 'Khac');
  const a = mk(UserRole.Collector, 'An');
  const b = mk(UserRole.Collector, 'Binh');
  const c = mk(UserRole.Collector, 'Chi');
  const crowd = Array.from({ length: 5 }, (_, i) =>
    mk(UserRole.Collector, `Dong${i}`),
  );
  const everyone = [org, rival, a, b, c, ...crowd];
  const myArt = [randomUUID(), randomUUID()];
  const myPrivateArt = randomUUID();
  const rivalArt = randomUUID();

  const http = () => request(app.getHttpServer());
  const tokens = new Map<string, string>();
  const t = (u: { id: string }) => ({
    Authorization: `Bearer ${tokens.get(u.id)}`,
  });

  const sign = (publicId: string, version: number) =>
    createHash('sha1')
      .update(
        `public_id=${publicId}&version=${version}${process.env.CLOUDINARY_API_SECRET}`,
      )
      .digest('hex');

  const form = (over: Record<string, unknown> = {}) => ({
    title: 'Triển lãm Hoa sen',
    description: 'Không gian tranh lụa',
    type: 'exhibition',
    startsAt: at(7 * DAY),
    endsAt: at(7 * DAY + 3 * 3600 * 1000),
    location: { mode: 'offline', venue: 'Xưởng Lan', address: '12 Hàng Bạc' },
    capacity: null,
    ...over,
  });

  const createEvent = async (over: Record<string, unknown> = {}) =>
    (await http().post('/api/events').set(t(org)).send(form(over)).expect(201))
      .body as EventBody;

  const publish = async (id: string) =>
    (await http().post(`/api/events/${id}/publish`).set(t(org)).expect(200))
      .body as EventBody;

  const register = (u: { id: string }, id: string, guestCount?: number) =>
    http()
      .post(`/api/events/${id}/register`)
      .set(t(u))
      .send(guestCount ? { guestCount } : {});

  const notes = (userId: string, type: string) =>
    ds.query<{ title: string; target_id: string }[]>(
      `SELECT title, target_id FROM notifications WHERE user_id = $1 AND type = $2`,
      [userId, type],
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
    jest
      .spyOn(app.get(CloudinaryService), 'destroy')
      .mockImplementation((ids: string[]) => {
        destroyed.push(...ids);
        return Promise.resolve();
      });
    for (const u of everyone) {
      tokens.set(
        u.id,
        jwt.sign({ sub: u.id, email: u.email, role: u.role, ev: true }),
      );
      await ds.query(
        `INSERT INTO user_summaries (user_id, full_name, avatar_url, seller_slug, updated_at)
         VALUES ($1, $2, NULL, $3, now())`,
        [u.id, u.name, u.role === UserRole.Seller ? `${u.name}-slug` : null],
      );
    }
    const art = (id: string, seller: string, title: string, pub: boolean) =>
      ds.query(
        `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, is_public, updated_at)
         VALUES ($1, $2, $3, NULL, $4, now())`,
        [id, seller, title, pub],
      );
    await art(myArt[0], org.id, 'Sen hồng', true);
    await art(myArt[1], org.id, 'Sen trắng', true);
    await art(myPrivateArt, org.id, 'Bản nháp', false);
    await art(rivalArt, rival.id, 'Của người khác', true);
    // a, b theo dõi nghệ sĩ => nhận thông báo khi đăng sự kiện
    await ds.query(
      `INSERT INTO follows (follower_id, followee_id) VALUES ($1, $3), ($2, $3)`,
      [a.id, b.id, org.id],
    );
  });

  afterAll(async () => {
    const ids = everyone.map((u) => u.id);
    await ds.query(
      `DELETE FROM outbox WHERE aggregate_id IN (SELECT id FROM events WHERE organizer_id = ANY($1))`,
      [ids],
    );
    await ds.query(`DELETE FROM events WHERE organizer_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM notifications WHERE user_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM follows WHERE followee_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM artwork_summaries WHERE seller_id = ANY($1)`, [
      ids,
    ]);
    await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [ids]);
    await app.close();
  });

  describe('Tạo và đăng', () => {
    it('chỉ nghệ sĩ tạo được; xem danh sách không cần đăng nhập', async () => {
      await http().post('/api/events').send(form()).expect(401);
      await http().post('/api/events').set(t(a)).send(form()).expect(403);
      await http().get('/api/events').expect(200);
      await http().get('/api/events/registrations/me').expect(401);
    });

    it('kiểm tra dữ liệu: giờ, địa điểm, số chỗ', async () => {
      const bad = (over: Record<string, unknown>) =>
        http().post('/api/events').set(t(org)).send(form(over)).expect(400);
      await bad({ endsAt: at(6 * DAY) });
      await bad({ startsAt: at(-DAY), endsAt: at(DAY) });
      await bad({ capacity: 0 });
      await bad({ location: { mode: 'offline' } });
      await bad({ location: { mode: 'online' } });
      await bad({
        type: 'online',
        location: { mode: 'offline', venue: 'Xưởng' },
      });
      await bad({ registrationDeadline: at(30 * DAY) });
      await bad({ title: '   ' });
    });

    it('ảnh bìa: vé trong thư mục riêng, chữ ký đúng mới nhận', async () => {
      const ticket = (
        await http().post('/api/events/upload-ticket').set(t(org)).expect(200)
      ).body as { items: { publicId: string }[] };
      const publicId = ticket.items[0].publicId;
      expect(publicId.startsWith(`artium/events/${org.id}/`)).toBe(true);
      await http()
        .post('/api/events')
        .set(t(org))
        .send(form({ cover: { publicId, version: 1, signature: 'sai' } }))
        .expect(400);
      await http()
        .post('/api/events')
        .set(t(org))
        .send(
          form({
            cover: {
              publicId: `artium/events/${rival.id}/x`,
              version: 1,
              signature: sign(`artium/events/${rival.id}/x`, 1),
            },
          }),
        )
        .expect(400);
      const ev = await createEvent({
        cover: { publicId, version: 7, signature: sign(publicId, 7) },
      });
      expect(ev.coverImageUrl).toContain(`/v7/${publicId}`);

      const updated = (
        await http()
          .put(`/api/events/${ev.id}`)
          .set(t(org))
          .send(form({ cover: null }))
          .expect(200)
      ).body as EventBody;
      expect(updated.coverImageUrl).toBeNull();
      expect(destroyed).toContain(publicId);
    });

    it('bản nháp: chỉ người tổ chức thấy; đăng => người theo dõi được báo', async () => {
      const ev = await createEvent({ title: 'Khai mạc mùa thu' });
      expect(ev).toMatchObject({ status: 'draft', isOrganizer: true });
      await http().get(`/api/events/${ev.id}`).expect(404);
      await http().get(`/api/events/${ev.id}`).set(t(a)).expect(404);
      await register(a, ev.id).expect(404);
      await http()
        .put(`/api/events/${ev.id}`)
        .set(t(rival))
        .send(form())
        .expect(404);

      const pub = await publish(ev.id);
      expect(pub.status).toBe('published');
      await http().post(`/api/events/${ev.id}/publish`).set(t(org)).expect(400);

      const anon = (await http().get(`/api/events/${ev.id}`).expect(200))
        .body as EventBody;
      expect(anon).toMatchObject({
        isOrganizer: false,
        myRegistration: null,
        registrationOpen: true,
        phase: 'upcoming',
        organizer: { id: org.id, fullName: 'Lan', sellerSlug: 'Lan-slug' },
      });
      const list = (
        await http()
          .get('/api/events')
          .query({ organizerId: org.id })
          .expect(200)
      ).body as PageBody<EventBody>;
      expect(list.items.map((e) => e.id)).toContain(ev.id);

      expect(await notes(a.id, 'followed_artist.event.published')).toEqual([
        expect.objectContaining({ target_id: ev.id }),
      ]);
      expect(await notes(b.id, 'followed_artist.event.published')).toHaveLength(
        1,
      );
      expect(await notes(c.id, 'followed_artist.event.published')).toHaveLength(
        0,
      );
    });

    it('sự kiện "chỉ người có link" không hiện trong danh sách', async () => {
      const ev = await createEvent({
        title: 'Buổi riêng',
        visibility: 'invite_only',
      });
      await publish(ev.id);
      const list = (
        await http()
          .get('/api/events')
          .query({ organizerId: org.id, pageSize: 50 })
          .expect(200)
      ).body as PageBody<EventBody>;
      expect(list.items.map((e) => e.id)).not.toContain(ev.id);
      await http().get(`/api/events/${ev.id}`).expect(200);
    });
  });

  describe('Đăng ký, giới hạn chỗ và danh sách chờ', () => {
    let id: string;

    beforeAll(async () => {
      const ev = await createEvent({
        title: 'Workshop vẽ lụa',
        type: 'workshop',
        capacity: 3,
      });
      id = ev.id;
      await publish(id);
    });

    it('còn chỗ => tham dự; hết chỗ => danh sách chờ', async () => {
      await register(org, id).expect(400);
      await register(a, id, 5).expect(400);

      const ra = (await register(a, id, 2).expect(200)).body as EventBody;
      expect(ra.myRegistration).toMatchObject({
        status: 'registered',
        guestCount: 2,
        waitlistPosition: null,
      });
      expect(ra.seatsLeft).toBe(1);
      await register(a, id).expect(409);

      const rb = (await register(b, id, 2).expect(200)).body as EventBody;
      expect(rb.myRegistration).toMatchObject({
        status: 'waitlisted',
        waitlistPosition: 1,
      });
      expect(rb.waitlistCount).toBe(1);

      // C chỉ cần 1 chỗ: vừa chỗ trống còn lại dù B đang chờ 2 chỗ
      const rc = (await register(c, id).expect(200)).body as EventBody;
      expect(rc.myRegistration?.status).toBe('registered');
      expect(rc.seatsLeft).toBe(0);

      expect(await notes(a.id, 'event.registered')).toHaveLength(1);
      expect(await notes(b.id, 'event.waitlisted')).toHaveLength(1);
      expect(await notes(org.id, 'organizer.event.registered')).toHaveLength(2);
      // CRM: mỗi lượt đăng ký (kể cả chờ) => 1 event để thêm khách vào danh bạ người tổ chức
      const crm = await ds.query<
        { payload: { userId: string; status: string } }[]
      >(
        `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = 'social.event.registered'`,
        [id],
      );
      expect(
        crm.map((r) => [r.payload.userId, r.payload.status]).sort(),
      ).toEqual(
        [
          [a.id, 'registered'],
          [b.id, 'waitlisted'],
          [c.id, 'registered'],
        ].sort(),
      );
    });

    it('hủy đăng ký => người chờ được đôn lên và được báo', async () => {
      const after = (
        await http().delete(`/api/events/${id}/register`).set(t(a)).expect(200)
      ).body as EventBody;
      expect(after.myRegistration).toBeNull();
      expect(after.registeredCount).toBe(3);
      await http().delete(`/api/events/${id}/register`).set(t(a)).expect(404);

      const vb = (await http().get(`/api/events/${id}`).set(t(b)).expect(200))
        .body as EventBody;
      expect(vb.myRegistration?.status).toBe('registered');
      expect(await notes(b.id, 'event.promoted')).toHaveLength(1);

      // Đăng ký lại sau khi hủy: dùng lại dòng cũ, xếp cuối hàng chờ
      const again = (await register(a, id).expect(200)).body as EventBody;
      expect(again.myRegistration).toMatchObject({
        status: 'waitlisted',
        waitlistPosition: 1,
      });
    });

    it('người tổ chức xem danh sách đăng ký + thống kê; người khác 404', async () => {
      await http()
        .get(`/api/events/${id}/registrations`)
        .set(t(rival))
        .expect(404);
      await http().get(`/api/events/${id}/registrations`).set(t(a)).expect(403);
      const res = (
        await http()
          .get(`/api/events/${id}/registrations`)
          .set(t(org))
          .expect(200)
      ).body as PageBody<RegistrationBody> & {
        stats: Record<string, number>;
      };
      expect(res.stats).toEqual({
        seats: 3,
        registered: 2,
        waitlisted: 1,
        cancelled: 0,
      });
      expect(res.items.map((r) => [r.user?.fullName, r.status])).toEqual([
        ['Binh', 'registered'],
        ['Chi', 'registered'],
        ['An', 'waitlisted'],
      ]);
      expect(res.items[2].waitlistPosition).toBe(1);
    });

    it('đổi số chỗ: không giảm dưới số đã giữ; tăng => đôn danh sách chờ', async () => {
      await http()
        .put(`/api/events/${id}`)
        .set(t(org))
        .send(form({ title: 'Workshop vẽ lụa', type: 'workshop', capacity: 2 }))
        .expect(400);
      const up = (
        await http()
          .put(`/api/events/${id}`)
          .set(t(org))
          .send(
            form({ title: 'Workshop vẽ lụa', type: 'workshop', capacity: 4 }),
          )
          .expect(200)
      ).body as EventBody;
      expect(up).toMatchObject({
        registeredCount: 4,
        waitlistCount: 0,
        seatsLeft: 0,
      });
      const va = (await http().get(`/api/events/${id}`).set(t(a)).expect(200))
        .body as EventBody;
      expect(va.myRegistration?.status).toBe('registered');
    });

    it('sự kiện tôi đăng ký', async () => {
      const mine = (
        await http().get('/api/events/registrations/me').set(t(b)).expect(200)
      ).body as PageBody<{
        registration: { status: string };
        event: { id: string; title: string };
      }>;
      expect(mine.items).toEqual([
        expect.objectContaining({
          registration: expect.objectContaining({
            status: 'registered',
          }) as unknown,
          event: expect.objectContaining({ id }) as unknown,
        }),
      ]);
    });

    it('nhiều người bấm cùng lúc không vượt số chỗ', async () => {
      const ev = await createEvent({
        title: 'Talk 1 chỗ',
        type: 'talk',
        capacity: 1,
      });
      await publish(ev.id);
      const results = await Promise.all(crowd.map((u) => register(u, ev.id)));
      expect(results.every((r) => r.status === 200)).toBe(true);
      const [row] = await ds.query<{ registered_count: number }[]>(
        `SELECT registered_count FROM events WHERE id = $1`,
        [ev.id],
      );
      expect(row.registered_count).toBe(1);
      const statuses = await ds.query<{ status: string; n: number }[]>(
        `SELECT status, COUNT(*)::int AS n FROM event_registrations WHERE event_id = $1 GROUP BY status ORDER BY status`,
        [ev.id],
      );
      expect(statuses).toEqual([
        { status: 'registered', n: 1 },
        { status: 'waitlisted', n: 4 },
      ]);
    });

    it('hết hạn đăng ký => 400; sự kiện đã bắt đầu => không hủy đăng ký được', async () => {
      const ev = await createEvent({ title: 'Có hạn', capacity: 10 });
      await publish(ev.id);
      await register(a, ev.id).expect(200);
      await ds.query(
        `UPDATE events SET registration_deadline = now() - interval '1 hour' WHERE id = $1`,
        [ev.id],
      );
      await register(b, ev.id).expect(400);
      await ds.query(
        `UPDATE events SET starts_at = now() - interval '10 minutes', registration_deadline = NULL WHERE id = $1`,
        [ev.id],
      );
      await http()
        .delete(`/api/events/${ev.id}/register`)
        .set(t(a))
        .expect(400);
      const v = (await http().get(`/api/events/${ev.id}`).expect(200))
        .body as EventBody;
      expect(v.phase).toBe('ongoing');
    });
  });

  describe('Sự kiện online', () => {
    it('link tham gia chỉ hiện cho người tổ chức và người đã có chỗ', async () => {
      const ev = await createEvent({
        title: 'Talk online',
        type: 'online',
        capacity: 1,
        location: { mode: 'online', url: 'https://meet.example/abc' },
      });
      await publish(ev.id);
      const url = (b: EventBody) => b.location.url;
      const view = async (u?: { id: string }) => {
        const r = http().get(`/api/events/${ev.id}`);
        return (await (u ? r.set(t(u)) : r).expect(200)).body as EventBody;
      };
      expect(url(await view())).toBeNull();
      expect(url(await view(org))).toBe('https://meet.example/abc');
      const list = (
        await http()
          .get('/api/events')
          .query({ organizerId: org.id, type: 'online' })
          .expect(200)
      ).body as PageBody<EventBody>;
      expect(list.items[0].location).toEqual({ mode: 'online', url: null });

      const ra = (await register(a, ev.id).expect(200)).body as EventBody;
      expect(url(ra)).toBe('https://meet.example/abc');
      const rb = (await register(b, ev.id).expect(200)).body as EventBody;
      expect(rb.myRegistration?.status).toBe('waitlisted');
      expect(url(rb)).toBeNull();
    });
  });

  describe('Tác phẩm trưng bày', () => {
    it('chỉ gắn tác phẩm công khai của chính mình, giữ thứ tự + nổi bật', async () => {
      const ev = await createEvent({ title: 'Trưng bày sen' });
      const put = (items: object[]) =>
        http().put(`/api/events/${ev.id}/artworks`).set(t(org)).send({ items });
      await put([{ artworkId: rivalArt }]).expect(400);
      await put([{ artworkId: myPrivateArt }]).expect(400);
      await put([{ artworkId: myArt[0] }, { artworkId: myArt[0] }]).expect(400);
      await http()
        .put(`/api/events/${ev.id}/artworks`)
        .set(t(rival))
        .send({ items: [] })
        .expect(404);

      const res = (
        await put([
          { artworkId: myArt[1] },
          { artworkId: myArt[0], isFeatured: true },
        ]).expect(200)
      ).body as EventBody;
      expect(res.artworks).toEqual([
        {
          id: myArt[1],
          title: 'Sen trắng',
          coverImageUrl: null,
          isFeatured: false,
        },
        {
          id: myArt[0],
          title: 'Sen hồng',
          coverImageUrl: null,
          isFeatured: true,
        },
      ]);
      const cleared = (await put([]).expect(200)).body as EventBody;
      expect(cleared.artworks).toEqual([]);
    });
  });

  describe('Hủy và xóa', () => {
    it('hủy => người đăng ký được báo, không đăng ký thêm được; xóa chỉ áp dụng bản nháp', async () => {
      const ev = await createEvent({ title: 'Sẽ bị hủy', capacity: 1 });
      await publish(ev.id);
      await register(a, ev.id).expect(200);
      await register(b, ev.id).expect(200);
      await http().delete(`/api/events/${ev.id}`).set(t(org)).expect(400);

      const cancelled = (
        await http().post(`/api/events/${ev.id}/cancel`).set(t(org)).expect(200)
      ).body as EventBody;
      expect(cancelled).toMatchObject({
        status: 'cancelled',
        registrationOpen: false,
      });
      await http().post(`/api/events/${ev.id}/cancel`).set(t(org)).expect(400);
      await register(c, ev.id).expect(400);
      await http()
        .put(`/api/events/${ev.id}`)
        .set(t(org))
        .send(form())
        .expect(400);

      const cancelNotes = await ds.query<{ user_id: string }[]>(
        `SELECT user_id FROM notifications WHERE type = 'event.cancelled' AND target_id = $1 ORDER BY user_id`,
        [ev.id],
      );
      expect(cancelNotes.map((n) => n.user_id).sort()).toEqual(
        [a.id, b.id].sort(),
      );
      const list = (
        await http()
          .get('/api/events')
          .query({ organizerId: org.id, pageSize: 50 })
          .expect(200)
      ).body as PageBody<EventBody>;
      expect(list.items.map((e) => e.id)).not.toContain(ev.id);

      const draft = await createEvent({ title: 'Nháp để xóa' });
      await http().delete(`/api/events/${draft.id}`).set(t(org)).expect(204);
      await http().get(`/api/events/${draft.id}`).set(t(org)).expect(404);
    });

    it('sự kiện của tôi: đủ trạng thái + đếm theo trạng thái; đã qua nằm ở tab past', async () => {
      const past = randomUUID();
      await ds.query(
        `INSERT INTO events (id, organizer_id, title, type, status, starts_at, ends_at, location, published_at)
         VALUES ($1, $2, 'Đã diễn ra', 'talk', 'published', now() - interval '3 days', now() - interval '2 days', '{"mode":"online","url":"https://meet.example"}', now() - interval '5 days')`,
        [past, org.id],
      );
      const mine = (
        await http().get('/api/events/mine').set(t(org)).expect(200)
      ).body as PageBody<EventBody> & { counts: Record<string, number> };
      expect(mine.counts.draft).toBeGreaterThanOrEqual(1);
      expect(mine.counts.cancelled).toBe(1);
      await http().get('/api/events/mine').set(t(a)).expect(403);

      const upcoming = (
        await http()
          .get('/api/events')
          .query({ organizerId: org.id, pageSize: 50 })
      ).body as PageBody<EventBody>;
      expect(upcoming.items.map((e) => e.id)).not.toContain(past);
      const pastList = (
        await http()
          .get('/api/events')
          .query({ organizerId: org.id, when: 'past' })
          .expect(200)
      ).body as PageBody<EventBody>;
      expect(pastList.items.map((e) => [e.id, e.phase])).toEqual([
        [past, 'ended'],
      ]);
    });
  });
});
