/**
 * E2E Mời vào sự kiện: gửi lời mời qua email (khớp tài khoản Artium theo email),
 * danh sách đã mời, RSVP bằng link (tham dự / có thể / không tham dự) theo giới hạn chỗ,
 * gửi lại / thu hồi, email báo hủy sự kiện. Chạy trên social_db thật, email được giả lập.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';
process.env.WEB_ORIGIN = 'https://artium.test';

import { configureServiceApp, UserRole } from '@app/common';
import { MailMessage, MailService } from '@app/mail';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SocialModule } from '../src/social.module';

interface InviteBody {
  id: string;
  email: string;
  name: string | null;
  user: { id: string; fullName: string } | null;
  rsvp: string;
  delivery: string;
}
interface InvitesPageBody {
  items: InviteBody[];
  total: number;
  stats: Record<string, number>;
}
interface InvitationBody {
  event: {
    id: string;
    title: string;
    registeredCount: number;
    waitlistCount: number;
    guestStats: { going: number; maybe: number; invited: number };
  };
  invite: {
    email: string;
    name: string | null;
    rsvp: string;
    onArtium: boolean;
  };
  registration: { status: string; guestCount: number } | null;
}

const DAY = 24 * 3600 * 1000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

describe('Event invites (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let mails: MailMessage[] = [];
  let failFor: string | null = null;

  const stamp = Date.now();
  const mk = (role: UserRole, name: string) => ({
    id: randomUUID(),
    email: `${name.toLowerCase()}-${stamp}@artium.test`,
    role,
    name,
  });
  const org = mk(UserRole.Seller, 'Lan');
  const rival = mk(UserRole.Seller, 'Khac');
  const member = mk(UserRole.Collector, 'An');
  const everyone = [org, rival, member];
  const guest = (n: string) => `${n}-${stamp}@khach.test`;

  const http = () => request(app.getHttpServer());
  const tokens = new Map<string, string>();
  const t = (u: { id: string }) => ({
    Authorization: `Bearer ${tokens.get(u.id)}`,
  });

  const createPublished = async (over: Record<string, unknown> = {}) => {
    const ev = (
      await http()
        .post('/api/events')
        .set(t(org))
        .send({
          title: 'Khai mạc Hoa sen',
          type: 'opening',
          startsAt: at(5 * DAY),
          endsAt: at(5 * DAY + 3 * 3600 * 1000),
          timezone: 'Asia/Ho_Chi_Minh',
          location: {
            mode: 'offline',
            venue: 'Xưởng Lan',
            address: '12 Hàng Bạc',
          },
          capacity: null,
          ...over,
        })
        .expect(201)
    ).body as { id: string };
    await http().post(`/api/events/${ev.id}/publish`).set(t(org)).expect(200);
    return ev.id;
  };

  const invite = (
    eventId: string,
    recipients: { email: string; name?: string }[],
  ) =>
    http()
      .post(`/api/events/${eventId}/invites`)
      .set(t(org))
      .send({ recipients, message: 'Mong được gặp bạn!' });

  /** Token RSVP lấy từ link trong email gần nhất gửi tới địa chỉ này. */
  const tokenFor = (email: string) => {
    const m = [...mails].reverse().find((x) => x.to === email);
    const match = m && /\/events\/rsvp\/([A-Za-z0-9_-]+)/.exec(m.text);
    if (!match) throw new Error(`Không có email mời tới ${email}`);
    return match[1];
  };

  const rsvp = (token: string, response: string, guestCount?: number) =>
    http()
      .post(`/api/events/invites/${token}/rsvp`)
      .send({ response, ...(guestCount ? { guestCount } : {}) });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    jest.spyOn(app.get(MailService), 'send').mockImplementation((msg) => {
      if (failFor && msg.to === failFor) {
        return Promise.reject(new Error('SMTP từ chối'));
      }
      mails.push(msg);
      return Promise.resolve();
    });
    for (const u of everyone) {
      tokens.set(
        u.id,
        jwt.sign({ sub: u.id, email: u.email, role: u.role, ev: true }),
      );
      await ds.query(
        `INSERT INTO user_summaries (user_id, full_name, avatar_url, email, seller_slug, updated_at)
         VALUES ($1, $2, NULL, $3, $4, now())`,
        [
          u.id,
          u.name,
          u.email,
          u.role === UserRole.Seller ? `${u.name}-slug` : null,
        ],
      );
    }
  });

  beforeEach(() => {
    mails = [];
    failFor = null;
  });

  afterAll(async () => {
    const ids = everyone.map((u) => u.id);
    await ds.query(
      `DELETE FROM outbox WHERE aggregate_id IN (SELECT id FROM events WHERE organizer_id = ANY($1))`,
      [ids],
    );
    await ds.query(`DELETE FROM events WHERE organizer_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM notifications WHERE user_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [ids]);
    await app.close();
  });

  it('gửi lời mời: khớp tài khoản, bỏ trùng / chính mình, email đúng mẫu', async () => {
    const id = await createPublished();
    const res = await invite(id, [
      { email: guest('minh'), name: 'Trần Minh' },
      { email: guest('minh').toUpperCase() },
      { email: member.email },
      { email: org.email },
    ]).expect(200);
    expect(res.body).toEqual({ invited: 2, skipped: 2, failed: 0 });

    expect(mails.map((m) => m.to).sort()).toEqual(
      [guest('minh'), member.email].sort(),
    );
    const minh = mails.find((m) => m.to === guest('minh'))!;
    expect(minh.subject).toBe('Lời mời tham dự: Khai mạc Hoa sen');
    expect(minh.fromName).toBe('Lan qua Artium');
    expect(minh.html).toContain('Chào Trần Minh,');
    expect(minh.html).toContain('Xưởng Lan, 12 Hàng Bạc');
    expect(minh.html).toContain('Asia/Ho_Chi_Minh');
    expect(minh.html).toContain('Mong được gặp bạn!');
    expect(minh.text).toContain('https://artium.test/events/rsvp/');
    // Người có tài khoản: lấy tên từ Artium
    expect(mails.find((m) => m.to === member.email)!.html).toContain(
      'Chào An,',
    );

    // Mời lại cùng email => bỏ qua, không gửi thêm
    mails = [];
    const again = await invite(id, [{ email: guest('minh') }]).expect(200);
    expect(again.body).toEqual({ invited: 0, skipped: 1, failed: 0 });
    expect(mails).toHaveLength(0);

    const list = (
      await http().get(`/api/events/${id}/invites`).set(t(org)).expect(200)
    ).body as InvitesPageBody;
    expect(list.total).toBe(2);
    expect(list.stats).toMatchObject({ invited: 2, pending: 2, failed: 0 });
    const byEmail = new Map(list.items.map((i) => [i.email, i]));
    expect(byEmail.get(member.email)!.user).toMatchObject({ id: member.id });
    expect(byEmail.get(guest('minh'))!.user).toBeNull();
    expect(byEmail.get(guest('minh'))!.delivery).toBe('sent');

    const search = (
      await http()
        .get(`/api/events/${id}/invites?q=minh`)
        .set(t(org))
        .expect(200)
    ).body as InvitesPageBody;
    expect(search.items.map((i) => i.email)).toEqual([guest('minh')]);
  });

  it('quyền và điều kiện: chỉ người tổ chức, sự kiện đã đăng', async () => {
    const id = await createPublished();
    await invite(id, []).expect(400);
    await invite(id, [{ email: 'khong-phai-email' }]).expect(400);
    await http()
      .post(`/api/events/${id}/invites`)
      .set(t(rival))
      .send({ recipients: [{ email: guest('x') }] })
      .expect(404);
    await http()
      .post(`/api/events/${id}/invites`)
      .set(t(member))
      .send({ recipients: [{ email: guest('x') }] })
      .expect(403);
    await http().get(`/api/events/${id}/invites`).set(t(rival)).expect(404);

    const draft = (
      await http()
        .post('/api/events')
        .set(t(org))
        .send({
          title: 'Nháp',
          type: 'talk',
          startsAt: at(DAY),
          endsAt: at(DAY + 3600 * 1000),
          location: { mode: 'online', url: 'https://meet.test/x' },
        })
        .expect(201)
    ).body as { id: string };
    const r = await invite(draft.id, [{ email: guest('x') }]).expect(400);
    expect((r.body as { message: string }).message).toContain('Đăng sự kiện');

    const preview = (
      await http()
        .get(`/api/events/${id}/invite-preview`)
        .set(t(org))
        .expect(200)
    ).body as { subject: string; html: string };
    expect(preview.subject).toBe('Lời mời tham dự: Khai mạc Hoa sen');
    expect(preview.html).toContain('{Tên}');
  });

  it('RSVP: tham dự tạo đăng ký theo số chỗ, đổi ý thì nhả chỗ và đôn danh sách chờ', async () => {
    const id = await createPublished({ capacity: 2 });
    await invite(id, [
      { email: guest('hoa'), name: 'Hoa' },
      { email: guest('lam'), name: 'Lâm' },
      { email: member.email },
    ]).expect(200);
    const hoa = tokenFor(guest('hoa'));
    const lam = tokenFor(guest('lam'));
    const an = tokenFor(member.email);

    await http().get('/api/events/invites/khong-ton-tai').expect(404);
    const open = (await http().get(`/api/events/invites/${hoa}`).expect(200))
      .body as InvitationBody;
    expect(open.invite).toMatchObject({
      rsvp: 'pending',
      onArtium: false,
      name: 'Hoa',
    });
    expect(open.event.guestStats).toEqual({ going: 0, maybe: 0, invited: 3 });

    // Hoa đi 2 người => hết chỗ; Lâm vào danh sách chờ
    let v = (await rsvp(hoa, 'going', 2).expect(200)).body as InvitationBody;
    expect(v.registration).toMatchObject({
      status: 'registered',
      guestCount: 2,
    });
    expect(v.event.registeredCount).toBe(2);
    v = (await rsvp(lam, 'going').expect(200)).body as InvitationBody;
    expect(v.registration).toMatchObject({ status: 'waitlisted' });
    await rsvp(lam, 'going').expect(200); // bấm lại không tạo trùng

    // An (có tài khoản) chọn "Có thể"
    v = (await rsvp(an, 'maybe').expect(200)).body as InvitationBody;
    expect(v.invite.rsvp).toBe('maybe');
    expect(v.registration).toBeNull();
    expect(v.event.guestStats).toEqual({ going: 1, maybe: 1, invited: 3 });

    // Đăng ký khách bằng email, nguồn 'invite'
    const regs = await ds.query<
      {
        guest_email: string;
        guest_name: string;
        source: string;
        status: string;
      }[]
    >(
      `SELECT guest_email, guest_name, source, status FROM event_registrations
        WHERE event_id = $1 ORDER BY created_at`,
      [id],
    );
    expect(regs).toEqual([
      {
        guest_email: guest('hoa'),
        guest_name: 'Hoa',
        source: 'invite',
        status: 'registered',
      },
      {
        guest_email: guest('lam'),
        guest_name: 'Lâm',
        source: 'invite',
        status: 'waitlisted',
      },
    ]);
    const orgNotes = await ds.query<{ title: string }[]>(
      `SELECT title FROM notifications WHERE user_id = $1 AND type = 'organizer.event.registered' AND target_id = $2`,
      [org.id, id],
    );
    expect(orgNotes.map((n) => n.title)).toEqual([
      'Hoa đã nhận lời mời tham dự',
    ]);

    // Hoa đổi ý => Lâm được đôn lên
    v = (await rsvp(hoa, 'not_going').expect(200)).body as InvitationBody;
    expect(v.registration).toBeNull();
    const lamView = (await http().get(`/api/events/invites/${lam}`).expect(200))
      .body as InvitationBody;
    expect(lamView.registration).toMatchObject({ status: 'registered' });
    expect(lamView.event.registeredCount).toBe(1);

    // An đổi sang tham dự => đăng ký bằng tài khoản, có thông báo + outbox cho CRM
    v = (await rsvp(an, 'going').expect(200)).body as InvitationBody;
    expect(v.registration).toMatchObject({ status: 'registered' });
    const mine = (
      await http().get(`/api/events/${id}`).set(t(member)).expect(200)
    ).body as { myRegistration: { status: string } | null };
    expect(mine.myRegistration).toMatchObject({ status: 'registered' });
    const outbox = await ds.query<{ payload: { userId: string } }[]>(
      `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = 'social.event.registered'`,
      [id],
    );
    expect(outbox.map((o) => o.payload.userId)).toEqual([member.id]);

    const stats = (
      await http().get(`/api/events/${id}/invites`).set(t(org)).expect(200)
    ).body as InvitesPageBody;
    expect(stats.stats).toMatchObject({
      going: 2,
      maybe: 0,
      notGoing: 1,
      pending: 0,
    });
    const going = (
      await http()
        .get(`/api/events/${id}/invites?rsvp=going`)
        .set(t(org))
        .expect(200)
    ).body as InvitesPageBody;
    expect(going.items.map((i) => i.email).sort()).toEqual(
      [guest('lam'), member.email].sort(),
    );

    await rsvp(an, 'bad').expect(400);
    await rsvp(an, 'going', 9).expect(400);
  });

  it('gửi lỗi được ghi nhận; gửi lại đổi link, thu hồi vô hiệu link', async () => {
    const id = await createPublished();
    failFor = guest('loi');
    const res = await invite(id, [
      { email: guest('loi') },
      { email: guest('ok') },
    ]).expect(200);
    expect(res.body).toEqual({ invited: 2, skipped: 0, failed: 1 });
    const list = (
      await http()
        .get(`/api/events/${id}/invites?delivery=failed`)
        .set(t(org))
        .expect(200)
    ).body as InvitesPageBody;
    expect(list.items.map((i) => i.email)).toEqual([guest('loi')]);
    expect(list.stats.failed).toBe(1);

    failFor = null;
    const resent = (
      await http()
        .post(`/api/events/${id}/invites/${list.items[0].id}/resend`)
        .set(t(org))
        .expect(200)
    ).body as InviteBody;
    expect(resent.delivery).toBe('sent');

    const ok = (
      await http()
        .get(`/api/events/${id}/invites?q=ok-`)
        .set(t(org))
        .expect(200)
    ).body as InvitesPageBody;
    const oldToken = tokenFor(guest('ok'));
    await http()
      .post(`/api/events/${id}/invites/${ok.items[0].id}/resend`)
      .set(t(org))
      .expect(200);
    const newToken = tokenFor(guest('ok'));
    expect(newToken).not.toBe(oldToken);
    await http().get(`/api/events/invites/${oldToken}`).expect(404);
    await http().get(`/api/events/invites/${newToken}`).expect(200);

    await http()
      .delete(`/api/events/${id}/invites/${ok.items[0].id}`)
      .set(t(rival))
      .expect(404);
    await http()
      .delete(`/api/events/${id}/invites/${ok.items[0].id}`)
      .set(t(org))
      .expect(204);
    await http().get(`/api/events/invites/${newToken}`).expect(404);
  });

  it('hủy sự kiện: email báo hủy cho người được mời (trừ ai đã từ chối), RSVP bị khóa', async () => {
    const id = await createPublished();
    await invite(id, [
      { email: guest('di'), name: 'Đi' },
      { email: guest('tuchoi') },
      { email: guest('chua') },
    ]).expect(200);
    await rsvp(tokenFor(guest('di')), 'going').expect(200);
    await rsvp(tokenFor(guest('tuchoi')), 'not_going').expect(200);
    const late = tokenFor(guest('chua'));

    mails = [];
    await http().post(`/api/events/${id}/cancel`).set(t(org)).expect(200);
    expect(mails.map((m) => m.to).sort()).toEqual(
      [guest('chua'), guest('di')].sort(),
    );
    const m = mails.find((x) => x.to === guest('di'))!;
    expect(m.subject).toBe('Khai mạc Hoa sen đã bị hủy');
    expect(m.html).toContain('Chào Đi,');
    expect(m.html).toContain('https://artium.test/events');

    const r = await rsvp(late, 'going').expect(400);
    expect((r.body as { message: string }).message).toBe('Sự kiện đã bị hủy');
    await invite(id, [{ email: guest('moi') }]).expect(400);
  });
});
