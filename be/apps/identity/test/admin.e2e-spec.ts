/**
 * E2E Quản trị (identity): danh sách / chi tiết người dùng, khóa – mở khóa (thu hồi phiên,
 * chặn đăng nhập, phát event cho service khác), đổi vai trò, hàng chờ xác minh nghệ sĩ,
 * thống kê, nhật ký thao tác. Chạy trên identity_db thật.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.MAILER_ENABLED = 'false';
process.env.GOOGLE_CLIENT_ID = '';

import { configureServiceApp } from '@app/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { IdentityModule } from '../src/identity.module';

interface Session {
  id: string;
  email: string;
  access: string;
  cookie: string;
}
interface PageBody<T> {
  items: T[];
  total: number;
}
interface UserItem {
  id: string;
  email: string;
  role: string;
  status: string;
  seller: { slug: string; verificationStatus: string } | null;
}
interface UserDetail extends UserItem {
  suspensionReason: string | null;
  sellerProfile: { profileId: string; verificationNote: string | null } | null;
  history: { action: string; summary: string; admin: { id: string } | null }[];
}

const cookieOf = (res: request.Response): string => {
  const c = (res.get('Set-Cookie') ?? []).find((x) =>
    x.startsWith('artium_rt='),
  );
  if (!c) throw new Error('Không có cookie refresh token');
  return c.split(';')[0];
};

describe('Admin (e2e, identity)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  const tag = randomUUID().slice(0, 8);
  const password = 'Matkhau123';
  const emails: string[] = [];
  const http = () => request(app.getHttpServer());
  const bearer = (s: Session) => ({ Authorization: `Bearer ${s.access}` });

  const register = async (name: string): Promise<Session> => {
    const email = `adm-${name}-${tag}@artium.test`;
    emails.push(email);
    const res = await http()
      .post('/api/auth/register')
      .send({ email, password, fullName: `${name} ${tag}` })
      .expect(201);
    const b = res.body as { accessToken: string; user: { id: string } };
    return {
      id: b.user.id,
      email,
      access: b.accessToken,
      cookie: cookieOf(res),
    };
  };
  const login = async (email: string) => {
    const res = await http().post('/api/auth/login').send({ email, password });
    return res;
  };

  let admin: Session;
  let buyer: Session;
  let artist: Session;
  let artistProfileId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [IdentityModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Identity');
    await app.init();
    ds = app.get(DataSource);

    admin = await register('quantri');
    await ds.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [admin.id]);
    const relog = await login(admin.email);
    admin.access = (relog.body as { accessToken: string }).accessToken;

    buyer = await register('nguoimua');
    artist = await register('nghesi');
    const created = await http()
      .post('/api/sellers/me')
      .set(bearer(artist))
      .send({ displayName: `Xưởng Gốm ${tag}`, taxCode: '0123456789' })
      .expect(201);
    artistProfileId = (created.body as { id: string }).id;
    const refreshed = await http()
      .post('/api/auth/refresh')
      .set('Cookie', artist.cookie)
      .expect(200);
    artist.access = (refreshed.body as { accessToken: string }).accessToken;
    artist.cookie = cookieOf(refreshed);
  });

  afterAll(async () => {
    const ids = (
      await ds.query<{ id: string }[]>(
        `SELECT id FROM users WHERE email = ANY($1)`,
        [emails],
      )
    ).map((r) => r.id);
    await ds.query(
      `DELETE FROM admin_audit_logs WHERE admin_id = ANY($1) OR target_id = ANY($1)`,
      [ids],
    );
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [ids]);
    await ds.query(
      `DELETE FROM outbox WHERE aggregate_id IN (SELECT id FROM seller_profiles WHERE user_id = ANY($1))`,
      [ids],
    );
    await ds.query(`DELETE FROM users WHERE id = ANY($1)`, [ids]);
    await app.close();
  });

  it('chỉ admin mới vào được', async () => {
    await http().get('/api/admin/users').expect(401);
    await http().get('/api/admin/users').set(bearer(buyer)).expect(403);
    await http().get('/api/admin/users/stats').set(bearer(artist)).expect(403);
    await http().get('/api/admin/users').set(bearer(admin)).expect(200);
  });

  it('danh sách: tìm theo email / tên nghệ sĩ, lọc vai trò', async () => {
    const byTag = (
      await http()
        .get(`/api/admin/users?q=${tag}&pageSize=50`)
        .set(bearer(admin))
        .expect(200)
    ).body as PageBody<UserItem>;
    expect(byTag.total).toBe(3);
    const sellers = (
      await http()
        .get(`/api/admin/users?q=${tag}&role=seller`)
        .set(bearer(admin))
        .expect(200)
    ).body as PageBody<UserItem>;
    expect(sellers.items.map((u) => u.email)).toEqual([artist.email]);
    expect(sellers.items[0].seller).toMatchObject({
      verificationStatus: 'unverified',
    });
    const byStudio = (
      await http()
        .get(`/api/admin/users?q=${encodeURIComponent(`Xưởng Gốm ${tag}`)}`)
        .set(bearer(admin))
        .expect(200)
    ).body as PageBody<UserItem>;
    expect(byStudio.items.map((u) => u.id)).toEqual([artist.id]);
    await http()
      .get('/api/admin/users?role=boss')
      .set(bearer(admin))
      .expect(400);
  });

  it('khóa tài khoản: bắt buộc lý do, thu hồi phiên, chặn đăng nhập, phát event; mở khóa lại được', async () => {
    await http()
      .patch(`/api/admin/users/${artist.id}/status`)
      .set(bearer(admin))
      .send({ status: 'suspended' })
      .expect(400);
    await http()
      .patch(`/api/admin/users/${admin.id}/status`)
      .set(bearer(admin))
      .send({ status: 'suspended', reason: 'thử tự khóa' })
      .expect(400);

    const res = await http()
      .patch(`/api/admin/users/${artist.id}/status`)
      .set(bearer(admin))
      .send({ status: 'suspended', reason: 'Bán tranh giả' })
      .expect(200);
    const d = res.body as UserDetail;
    expect(d.status).toBe('suspended');
    expect(d.suspensionReason).toBe('Bán tranh giả');
    expect(d.history[0]).toMatchObject({
      action: 'user.suspended',
      admin: { id: admin.id },
    });

    // Phiên cũ bị thu hồi, đăng nhập lại bị chặn
    await http()
      .post('/api/auth/refresh')
      .set('Cookie', artist.cookie)
      .expect(401);
    const blocked = await login(artist.email);
    expect(blocked.status).toBe(403);

    const events = await ds.query<
      { event_type: string; payload: Record<string, unknown> }[]
    >(
      `SELECT event_type, payload FROM outbox
        WHERE (aggregate_id = $1 OR aggregate_id = $2)
          AND event_type IN ('identity.user.updated', 'identity.seller_profile.upserted')
        ORDER BY created_at DESC, event_type`,
      [artist.id, artistProfileId],
    );
    expect(
      events.find((e) => e.event_type === 'identity.user.updated')!.payload,
    ).toMatchObject({ status: 'suspended' });
    expect(
      events.find((e) => e.event_type === 'identity.seller_profile.upserted')!
        .payload,
    ).toMatchObject({ ownerActive: false });

    const suspended = (
      await http()
        .get(`/api/admin/users?q=${tag}&status=suspended`)
        .set(bearer(admin))
        .expect(200)
    ).body as PageBody<UserItem>;
    expect(suspended.items.map((u) => u.id)).toEqual([artist.id]);

    await http()
      .patch(`/api/admin/users/${artist.id}/status`)
      .set(bearer(admin))
      .send({ status: 'active', reason: 'Đã xác minh lại' })
      .expect(200);
    const ok = await login(artist.email);
    expect(ok.status).toBe(200);
    artist.access = (ok.body as { accessToken: string }).accessToken;
    const [latest] = await ds.query<{ payload: { ownerActive: boolean } }[]>(
      `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = 'identity.seller_profile.upserted'
        ORDER BY created_at DESC LIMIT 1`,
      [artistProfileId],
    );
    expect(latest.payload.ownerActive).toBe(true);
  });

  it('đổi vai trò: không tự đổi, seller cần hồ sơ, phiên cũ bị thu hồi', async () => {
    await http()
      .patch(`/api/admin/users/${admin.id}/role`)
      .set(bearer(admin))
      .send({ role: 'collector' })
      .expect(400);
    const noProfile = await http()
      .patch(`/api/admin/users/${buyer.id}/role`)
      .set(bearer(admin))
      .send({ role: 'seller' })
      .expect(400);
    expect((noProfile.body as { message: string }).message).toContain(
      'hồ sơ nghệ sĩ',
    );

    const res = await http()
      .patch(`/api/admin/users/${buyer.id}/role`)
      .set(bearer(admin))
      .send({ role: 'admin' })
      .expect(200);
    expect((res.body as UserDetail).role).toBe('admin');
    await http()
      .post('/api/auth/refresh')
      .set('Cookie', buyer.cookie)
      .expect(401);
    const again = await login(buyer.email);
    expect((again.body as { user: { role: string } }).user.role).toBe('admin');

    // Không khóa được quản trị viên
    await http()
      .patch(`/api/admin/users/${buyer.id}/status`)
      .set(bearer(admin))
      .send({ status: 'suspended', reason: 'thử khóa admin' })
      .expect(400);
    await http()
      .patch(`/api/admin/users/${buyer.id}/role`)
      .set(bearer(admin))
      .send({ role: 'collector' })
      .expect(200);
  });

  it('xác minh nghệ sĩ: yêu cầu → hàng chờ → từ chối (bắt buộc lý do) → gửi lại → duyệt', async () => {
    await http()
      .post('/api/sellers/me/verification-request')
      .set(bearer(artist))
      .expect(200);
    const queue = (
      await http()
        .get(`/api/admin/sellers/verifications?q=${tag}`)
        .set(bearer(admin))
        .expect(200)
    ).body as PageBody<{
      profileId: string;
      verificationRequestedAt: string | null;
      taxCode: string | null;
      owner: { email: string };
    }>;
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0]).toMatchObject({
      profileId: artistProfileId,
      taxCode: '0123456789',
      owner: { email: artist.email },
    });
    expect(queue.items[0].verificationRequestedAt).not.toBeNull();

    await http()
      .patch(`/api/admin/sellers/${artistProfileId}/verification`)
      .set(bearer(admin))
      .send({ status: 'rejected' })
      .expect(400);
    await http()
      .patch(`/api/admin/sellers/${artistProfileId}/verification`)
      .set(bearer(admin))
      .send({ status: 'pending' })
      .expect(400);
    await http()
      .patch(`/api/admin/sellers/${artistProfileId}/verification`)
      .set(bearer(admin))
      .send({ status: 'rejected', note: 'Thiếu ảnh tác phẩm thật' })
      .expect(200);

    // Nghệ sĩ thấy lý do và gửi lại
    const mine = (
      await http().get('/api/sellers/me').set(bearer(artist)).expect(200)
    ).body as { verificationStatus: string; verificationNote: string | null };
    expect(mine).toMatchObject({
      verificationStatus: 'rejected',
      verificationNote: 'Thiếu ảnh tác phẩm thật',
    });
    await http()
      .post('/api/sellers/me/verification-request')
      .set(bearer(artist))
      .expect(200);
    const again = (
      await http().get('/api/sellers/me').set(bearer(artist)).expect(200)
    ).body as { verificationStatus: string; verificationNote: string | null };
    expect(again).toMatchObject({
      verificationStatus: 'pending',
      verificationNote: null,
    });

    const done = await http()
      .patch(`/api/admin/sellers/${artistProfileId}/verification`)
      .set(bearer(admin))
      .send({ status: 'verified' })
      .expect(200);
    expect(
      (done.body as { verificationStatus: string }).verificationStatus,
    ).toBe('verified');
    const pub = (
      await http()
        .get(`/api/admin/sellers/verifications?status=verified&q=${tag}`)
        .set(bearer(admin))
        .expect(200)
    ).body as PageBody<unknown>;
    expect(pub.total).toBe(1);

    const detail = (
      await http()
        .get(`/api/admin/users/${artist.id}`)
        .set(bearer(admin))
        .expect(200)
    ).body as UserDetail;
    expect(detail.history.map((h) => h.action)).toEqual([
      'seller.verified',
      'seller.rejected',
      'user.reactivated',
      'user.suspended',
    ]);
    const audit = (
      await http()
        .get(`/api/admin/audit-logs?targetId=${artistProfileId}`)
        .set(bearer(admin))
        .expect(200)
    ).body as PageBody<{ summary: string }>;
    expect(audit.items[1].summary).toContain('Thiếu ảnh tác phẩm thật');
  });

  it('thống kê: đếm theo vai trò, đăng ký theo ngày đủ số ngày', async () => {
    const s = (
      await http()
        .get('/api/admin/users/stats?days=7')
        .set(bearer(admin))
        .expect(200)
    ).body as {
      total: number;
      byRole: Record<string, number>;
      newInPeriod: number;
      daily: { date: string; signups: number }[];
    };
    expect(s.daily).toHaveLength(7);
    expect(s.daily[6].signups).toBeGreaterThanOrEqual(3);
    expect(s.byRole.admin).toBeGreaterThanOrEqual(1);
    expect(s.total).toBe(s.byRole.collector + s.byRole.seller + s.byRole.admin);
    expect(s.newInPeriod).toBeGreaterThanOrEqual(3);
    await http()
      .get('/api/admin/users/stats?days=500')
      .set(bearer(admin))
      .expect(400);
  });
});
