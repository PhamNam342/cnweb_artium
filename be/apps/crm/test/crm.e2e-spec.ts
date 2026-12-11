/**
 * E2E CRM: đồng bộ khách từ event, danh bạ, nhóm khách, chiến dịch email (job gửi, theo dõi mở / click,
 * hủy đăng ký) và phòng xem riêng. Chạy trên crm_db thật; consumer gọi thẳng handle(), job gọi tick().
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CAMPAIGN_WORKER_ENABLED = 'false';
process.env.SMTP_HOST = '';
process.env.CRM_LINK_SECRET = 'e2e-crm-link-secret-0123456789';
process.env.WEB_ORIGIN = 'http://web.test';
process.env.PUBLIC_API_ORIGIN = 'http://api.test';

import { configureServiceApp, UserRole } from '@app/common';
import {
  CatalogEvents,
  CommerceEvents,
  EventEnvelope,
  IdentityEvents,
  SocialEvents,
} from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CampaignsService } from '../src/campaigns/campaigns.service';
import { CrmModule } from '../src/crm.module';
import { CrmMailService, MailMessage } from '../src/mail/mail.service';
import { CrmEventsConsumer } from '../src/sync/crm-events.consumer';

interface ContactBody {
  id: string;
  email: string;
  fullName: string | null;
  source: string;
  status: string;
  tags: string[];
  totalOrders: number;
  totalSpent: number;
  lastOrderAt: string | null;
  segments?: { id: string; name: string }[];
}
interface ContactPage {
  items: ContactBody[];
  total: number;
  stats: { total: number; active: number; customers: number; revenue: number };
}
interface SegmentBody {
  id: string;
  type: string;
  memberCount: number;
}
interface CampaignBody {
  id: string;
  status: string;
  body: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  openedCount: number;
  clickedCount: number;
}
interface PvBody {
  id: string;
  url: string;
  status: string;
  viewCount: number;
  hasPassword: boolean;
  artworks: { artworkId: string; purchasable: boolean; price: number | null }[];
  inviteeCount: number;
  viewedInviteeCount: number;
}

describe('CRM (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let consumer: CrmEventsConsumer;
  let campaigns: CampaignsService;
  const mails: MailMessage[] = [];

  const mk = (role: UserRole, name: string) => ({
    id: randomUUID(),
    email: `${name.toLowerCase()}-${Date.now()}@artium.test`,
    role,
    name,
  });
  const lan = mk(UserRole.Seller, 'Lan');
  const minh = mk(UserRole.Seller, 'Minh');
  const an = mk(UserRole.Collector, 'An');
  const binh = mk(UserRole.Collector, 'Binh');
  const chi = mk(UserRole.Collector, 'Chi');
  const everyone = [lan, minh, an, binh, chi];
  const lanArt = [randomUUID(), randomUUID(), randomUUID()];
  const minhArt = randomUUID();
  const guestEmail = `khach-${Date.now()}@ngoai.test`;

  const http = () => request(app.getHttpServer());
  const tokens = new Map<string, string>();
  const t = (u: { id: string }) => ({
    Authorization: `Bearer ${tokens.get(u.id)}`,
  });

  const env = <T>(
    type: string,
    payload: T,
    id: string = randomUUID(),
  ): EventEnvelope<T> => ({
    id,
    type,
    source: 'test',
    occurredAt: new Date().toISOString(),
    payload,
  });
  const contactsOf = async (u: { id: string }, query = '') =>
    (await http().get(`/api/crm/contacts${query}`).set(t(u)).expect(200))
      .body as ContactPage;
  const contactByEmail = async (u: { id: string }, email: string) =>
    (await contactsOf(u, `?q=${encodeURIComponent(email)}`)).items[0];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CrmModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Crm');
    await app.init();
    ds = app.get(DataSource);
    consumer = app.get(CrmEventsConsumer);
    campaigns = app.get(CampaignsService);
    jest
      .spyOn(app.get(CrmMailService), 'send')
      .mockImplementation((m: MailMessage) => {
        mails.push(m);
        return Promise.resolve();
      });
    const jwt = app.get(JwtService);
    for (const u of everyone) {
      tokens.set(
        u.id,
        jwt.sign({ sub: u.id, email: u.email, role: u.role, ev: true }),
      );
    }
  });

  afterAll(async () => {
    const ids = everyone.map((u) => u.id);
    await ds.query(`DELETE FROM private_views WHERE seller_id = ANY($1)`, [
      ids,
    ]);
    await ds.query(`DELETE FROM email_campaigns WHERE seller_id = ANY($1)`, [
      ids,
    ]);
    await ds.query(`DELETE FROM segments WHERE seller_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM contacts WHERE seller_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM artwork_summaries WHERE seller_id = ANY($1)`, [
      ids,
    ]);
    await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [ids]);
    await app.close();
  });

  describe('Đồng bộ từ event', () => {
    it('projection người dùng + tác phẩm', async () => {
      for (const u of everyone) {
        await consumer.handle(
          env(IdentityEvents.UserRegistered, {
            userId: u.id,
            email: u.email.toUpperCase(),
            fullName: u.name,
            avatarUrl: null,
            provider: 'password',
          }),
        );
      }
      await consumer.handle(
        env(IdentityEvents.SellerProfileUpserted, {
          sellerId: lan.id,
          profileId: randomUUID(),
          slug: 'lan-e2e',
          displayName: 'Lan',
          avatarUrl: null,
          isVerified: false,
        }),
      );
      const art = (
        id: string,
        sellerId: string,
        title: string,
        status: string,
      ) =>
        consumer.handle(
          env(CatalogEvents.ArtworkPublished, {
            artworkId: id,
            sellerId,
            title,
            coverImageUrl: null,
            listingType: 'fixed',
            status,
            price: 5_000_000,
            quantityAvailable: 1,
          }),
        );
      await art(lanArt[0], lan.id, 'Sen hồng', 'published');
      await art(lanArt[1], lan.id, 'Bản phác', 'draft');
      await art(lanArt[2], lan.id, 'Đã gỡ', 'published');
      await consumer.handle(
        env(CatalogEvents.ArtworkArchived, {
          artworkId: lanArt[2],
          sellerId: lan.id,
          title: 'Đã gỡ',
          coverImageUrl: null,
          listingType: 'fixed',
          status: 'published',
          price: 5_000_000,
          quantityAvailable: 1,
          reason: 'archived',
        }),
      );
      await art(minhArt, minh.id, 'Của Minh', 'published');
      const [u] = await ds.query<{ email: string; seller_slug: string }[]>(
        `SELECT email, seller_slug FROM user_summaries WHERE user_id = $1`,
        [lan.id],
      );
      expect(u).toEqual({ email: lan.email, seller_slug: 'lan-e2e' });
      const [a] = await ds.query<{ status: string }[]>(
        `SELECT status FROM artwork_summaries WHERE artwork_id = $1`,
        [lanArt[2]],
      );
      expect(a.status).toBe('archived');
    });

    it('đơn đã thanh toán: tách theo nghệ sĩ, cộng dồn, idempotent; nghệ sĩ không thành khách của mình', async () => {
      const paid = (
        id: string,
        buyerId: string,
        lines: [string, number, number][],
      ) =>
        env(
          CommerceEvents.OrderPaid,
          {
            orderId: randomUUID(),
            orderNumber: 'AR-1',
            buyerId,
            totalAmount: 0,
            paidAt: new Date().toISOString(),
            items: lines.map(([sellerId, unitPrice, quantity]) => ({
              artworkId: randomUUID(),
              sellerId,
              unitPrice,
              quantity,
            })),
            sellerIds: [...new Set(lines.map((l) => l[0]))],
          },
          id,
        );
      const e1 = paid(randomUUID(), an.id, [
        [lan.id, 3_000_000, 2],
        [minh.id, 1_000_000, 1],
      ]);
      await expect(consumer.handle(e1)).resolves.toBe(true);
      await expect(consumer.handle(e1)).resolves.toBe(false);
      await consumer.handle(
        paid(randomUUID(), an.id, [[lan.id, 4_000_000, 1]]),
      );
      await consumer.handle(
        paid(randomUUID(), lan.id, [[lan.id, 1_000_000, 1]]),
      );

      const c = await contactByEmail(lan, an.email);
      expect(c).toMatchObject({
        source: 'purchase',
        totalOrders: 2,
        totalSpent: 10_000_000,
      });
      expect((await contactByEmail(minh, an.email)).totalSpent).toBe(1_000_000);
      expect(await contactByEmail(lan, lan.email)).toBeUndefined();
    });

    it('hóa đơn: khách không có tài khoản vẫn vào danh bạ theo email', async () => {
      await consumer.handle(
        env(CommerceEvents.InvoicePaid, {
          invoiceId: randomUUID(),
          invoiceNumber: 'INV-1',
          sellerId: lan.id,
          buyerId: null,
          customerEmail: guestEmail.toUpperCase(),
          customerName: 'Khách Ngoài',
          totalAmount: 2_500_000,
          paidAt: new Date().toISOString(),
          items: [],
        }),
      );
      expect(await contactByEmail(lan, guestEmail)).toMatchObject({
        fullName: 'Khách Ngoài',
        totalOrders: 1,
        totalSpent: 2_500_000,
      });
    });

    it('đăng ký sự kiện / nhắn tin: thêm khách, giữ nguồn đầu tiên', async () => {
      await consumer.handle(
        env(SocialEvents.EventRegistered, {
          eventId: randomUUID(),
          eventTitle: 'Triển lãm',
          organizerId: lan.id,
          userId: binh.id,
          status: 'registered',
        }),
      );
      await consumer.handle(
        env(SocialEvents.InquiryStarted, {
          conversationId: randomUUID(),
          sellerId: lan.id,
          userId: chi.id,
        }),
      );
      await consumer.handle(
        env(SocialEvents.InquiryStarted, {
          conversationId: randomUUID(),
          sellerId: lan.id,
          userId: an.id,
        }),
      );
      expect((await contactByEmail(lan, binh.email)).source).toBe('event');
      expect((await contactByEmail(lan, chi.email)).source).toBe('inquiry');
      expect((await contactByEmail(lan, an.email)).source).toBe('purchase');
    });
  });

  describe('Danh bạ', () => {
    it('chỉ nghệ sĩ / admin', async () => {
      await http().get('/api/crm/contacts').expect(401);
      await http().get('/api/crm/contacts').set(t(an)).expect(403);
    });

    it('danh sách + thống kê, tìm kiếm an toàn với ký tự đặc biệt', async () => {
      const p = await contactsOf(lan);
      expect(p.stats).toMatchObject({
        total: 4,
        active: 4,
        customers: 2,
        revenue: 12_500_000,
      });
      expect((await contactsOf(lan, '?q=%25')).total).toBe(0);
      expect((await contactsOf(lan, '?sort=spent')).items[0].email).toBe(
        an.email,
      );
      expect(
        (await contactsOf(lan, '?source=event')).items.map((c) => c.email),
      ).toEqual([binh.email]);
    });

    it('thêm tay, trùng email => 409; sửa; không đụng được khách của người khác', async () => {
      const created = (
        await http()
          .post('/api/crm/contacts')
          .set(t(lan))
          .send({
            email: ' Moi@Example.TEST ',
            fullName: 'Khách mới',
            tags: ['VIP', ' vip '],
          })
          .expect(201)
      ).body as ContactBody;
      expect(created).toMatchObject({
        email: 'moi@example.test',
        source: 'manual',
        tags: ['vip'],
      });
      await http()
        .post('/api/crm/contacts')
        .set(t(lan))
        .send({ email: 'moi@example.test' })
        .expect(409);
      await http()
        .patch(`/api/crm/contacts/${created.id}`)
        .set(t(lan))
        .send({ phone: '0912345678', status: 'unsubscribed' })
        .expect(200);
      await http()
        .patch(`/api/crm/contacts/${created.id}`)
        .set(t(lan))
        .send({ status: 'active' })
        .expect(409);
      await http()
        .get(`/api/crm/contacts/${created.id}`)
        .set(t(minh))
        .expect(404);
      await http()
        .delete(`/api/crm/contacts/${created.id}`)
        .set(t(minh))
        .expect(404);
    });

    it('nhập CSV: tạo mới + cập nhật, gộp nhãn', async () => {
      const r = (
        await http()
          .post('/api/crm/contacts/import')
          .set(t(lan))
          .send({
            rows: [
              {
                email: 'nhap1@example.test',
                fullName: 'Nhập 1',
                tags: ['csv'],
              },
              { email: binh.email, tags: ['csv'] },
            ],
          })
          .expect(200)
      ).body as { created: number; updated: number };
      expect(r).toEqual({ created: 1, updated: 1 });
      const b = await contactByEmail(lan, binh.email);
      expect(b.tags).toContain('csv');
      expect(b.fullName).toBe('Binh');
    });

    it('thao tác hàng loạt gắn nhãn + danh sách nhãn', async () => {
      const a = await contactByEmail(lan, an.email);
      const g = await contactByEmail(lan, guestEmail);
      await http()
        .post('/api/crm/contacts/bulk')
        .set(t(lan))
        .send({ ids: [a.id, g.id], action: 'add_tag', tag: 'Khách VIP' })
        .expect(200);
      const tags = (
        await http().get('/api/crm/contacts/tags').set(t(lan)).expect(200)
      ).body as string[];
      expect(tags).toEqual(expect.arrayContaining(['khách vip', 'csv', 'vip']));
      expect(
        (await contactsOf(lan, `?tag=${encodeURIComponent('khách vip')}`))
          .total,
      ).toBe(2);
    });
  });

  let vip: SegmentBody;
  describe('Nhóm khách', () => {
    it('nhóm tĩnh: thêm / bớt thành viên, không nhận khách của người khác', async () => {
      const a = await contactByEmail(lan, an.email);
      vip = (
        await http()
          .post('/api/crm/segments')
          .set(t(lan))
          .send({ name: 'VIP', type: 'static', contactIds: [a.id] })
          .expect(201)
      ).body as SegmentBody;
      expect(vip.memberCount).toBe(1);
      const g = await contactByEmail(lan, guestEmail);
      await http()
        .post(`/api/crm/segments/${vip.id}/members`)
        .set(t(lan))
        .send({ contactIds: [g.id] })
        .expect(200);
      const foreign = await contactByEmail(minh, an.email);
      await http()
        .post(`/api/crm/segments/${vip.id}/members`)
        .set(t(lan))
        .send({ contactIds: [foreign.id] })
        .expect(400);
      expect((await contactsOf(lan, `?segmentId=${vip.id}`)).total).toBe(2);
    });

    it('nhóm theo điều kiện: xem trước, tự tính, không thêm tay', async () => {
      const rules = [
        { field: 'total_spent', op: 'gte', value: 2_000_000 },
        { field: 'last_order_days', op: 'lte', value: 30 },
      ];
      const preview = (
        await http()
          .post('/api/crm/segments/preview')
          .set(t(lan))
          .send({ rules })
          .expect(200)
      ).body as { count: number };
      expect(preview.count).toBe(2);
      const seg = (
        await http()
          .post('/api/crm/segments')
          .set(t(lan))
          .send({ name: 'Mua nhiều', type: 'dynamic', rules })
          .expect(201)
      ).body as SegmentBody;
      expect(seg.memberCount).toBe(2);
      const b = await contactByEmail(lan, binh.email);
      await http()
        .post(`/api/crm/segments/${seg.id}/members`)
        .set(t(lan))
        .send({ contactIds: [b.id] })
        .expect(400);
      await http()
        .post('/api/crm/segments')
        .set(t(lan))
        .send({
          name: 'Sai',
          type: 'dynamic',
          rules: [{ field: 'source', op: 'gte', value: 'x' }],
        })
        .expect(400);
      await http()
        .post('/api/crm/segments')
        .set(t(lan))
        .send({ name: 'Thiếu điều kiện', type: 'dynamic' })
        .expect(400);
    });
  });

  describe('Email marketing', () => {
    let camp: CampaignBody;

    it('tạo nháp từ chữ thường, đếm người nhận', async () => {
      camp = (
        await http()
          .post('/api/crm/campaigns')
          .set(t(lan))
          .send({
            name: 'Thu 2026',
            subject: 'Bộ sưu tập mới',
            body: 'Chào bạn <b>thân mến</b>,\n\nXem tại https://artium.test/lan nhé.',
            segmentIds: [vip.id],
          })
          .expect(201)
      ).body as CampaignBody;
      expect(camp.status).toBe('draft');
      const [row] = await ds.query<{ body_html: string }[]>(
        `SELECT body_html FROM email_campaigns WHERE id = $1`,
        [camp.id],
      );
      expect(row.body_html).toContain('&lt;b&gt;');
      expect(row.body_html).toContain('href="https://artium.test/lan"');
      const aud = (
        await http()
          .get(`/api/crm/campaigns/audience?segmentIds=${vip.id}`)
          .set(t(lan))
          .expect(200)
      ).body as { count: number };
      expect(aud.count).toBe(2);
    });

    it('gửi thử tới email nghệ sĩ', async () => {
      mails.length = 0;
      await http()
        .post(`/api/crm/campaigns/${camp.id}/send-test`)
        .set(t(lan))
        .expect(200);
      expect(mails).toHaveLength(1);
      expect(mails[0].to).toBe(lan.email);
      expect(mails[0].subject).toContain('[Gửi thử]');
    });

    it('gửi ngay: job chốt danh sách, bỏ khách hủy đăng ký, theo dõi mở / click', async () => {
      // Khách hủy đăng ký trước giờ gửi => không có trong danh sách
      const g = await contactByEmail(lan, guestEmail);
      await http()
        .patch(`/api/crm/contacts/${g.id}`)
        .set(t(lan))
        .send({ status: 'unsubscribed' })
        .expect(200);
      await http()
        .post(`/api/crm/campaigns/${camp.id}/schedule`)
        .set(t(lan))
        .send({})
        .expect(200);
      await http()
        .put(`/api/crm/campaigns/${camp.id}`)
        .set(t(lan))
        .send({ name: 'x', subject: 'x', body: 'x', segmentIds: [] })
        .expect(400);
      mails.length = 0;
      const r = await campaigns.tick(50);
      expect(r).toMatchObject({ started: 1, sent: 1, failed: 0 });
      expect(mails).toHaveLength(1);
      const m = mails[0];
      expect(m.to).toBe(an.email);
      expect(m.unsubscribeUrl).toMatch(
        /^http:\/\/api\.test\/api\/crm\/unsubscribe\//,
      );
      expect(m.html).not.toContain('href="https://artium.test/lan"');

      const got = (
        await http()
          .get(`/api/crm/campaigns/${camp.id}`)
          .set(t(lan))
          .expect(200)
      ).body as CampaignBody;
      expect(got).toMatchObject({
        status: 'sent',
        recipientCount: 1,
        sentCount: 1,
      });

      const pixel = /src="(http:\/\/api\.test[^"]+open\.gif[^"]+)"/.exec(
        m.html,
      )![1];
      const click =
        /href="(http:\/\/api\.test\/api\/crm\/t\/[^"]+\/click[^"]+)"/
          .exec(m.html)![1]
          .replace(/&amp;/g, '&');
      const path = (u: string) => u.replace('http://api.test', '');
      await http()
        .get(path(pixel).replace(/s=[^&]+/, 's=sai'))
        .expect(200);
      expect(
        (
          (await http().get(`/api/crm/campaigns/${camp.id}`).set(t(lan)))
            .body as CampaignBody
        ).openedCount,
      ).toBe(0);
      await http()
        .get(path(pixel))
        .expect(200)
        .expect('Content-Type', /image\/gif/);
      await http().get(path(pixel)).expect(200);
      const res = await http().get(path(click)).expect(302);
      expect(res.headers.location).toBe('https://artium.test/lan');
      await http()
        .get(
          path(click).replace(
            /u=[^&]+/,
            `u=${encodeURIComponent('javascript:alert(1)')}`,
          ),
        )
        .expect(400);
      const after = (
        await http().get(`/api/crm/campaigns/${camp.id}`).set(t(lan))
      ).body as CampaignBody;
      expect(after).toMatchObject({ openedCount: 1, clickedCount: 1 });
      const rec = (
        await http()
          .get(`/api/crm/campaigns/${camp.id}/recipients`)
          .set(t(lan))
          .expect(200)
      ).body as {
        items: {
          email: string;
          openedAt: string | null;
          clickedAt: string | null;
        }[];
      };
      expect(rec.items[0].email).toBe(an.email);
      expect(rec.items[0].clickedAt).not.toBeNull();
    });

    it('hủy đăng ký qua link: GET chỉ hiện trang, POST mới hủy; chữ ký sai bị từ chối', async () => {
      const m = mails[0];
      const path = m.unsubscribeUrl!.replace('http://api.test', '');
      const page = await http().get(path).expect(200);
      expect(page.text).toContain('Xác nhận hủy đăng ký');
      expect((await contactByEmail(lan, an.email)).status).toBe('active');
      await http()
        .post(path.replace(/s=[^&]+/, 's=sai'))
        .expect(400);
      await http().post(path).expect(200);
      expect((await contactByEmail(lan, an.email)).status).toBe('unsubscribed');
    });

    it('nhân bản thành nháp; không ai nhận thì không gửi được; hủy hẹn giờ', async () => {
      const copy = (
        await http()
          .post(`/api/crm/campaigns/${camp.id}/duplicate`)
          .set(t(lan))
          .expect(201)
      ).body as CampaignBody;
      expect(copy.status).toBe('draft');
      expect(copy.body).toContain('https://artium.test/lan');
      // Cả 2 khách VIP đều đã hủy đăng ký
      await http()
        .post(`/api/crm/campaigns/${copy.id}/schedule`)
        .set(t(lan))
        .send({})
        .expect(400);
      await http()
        .put(`/api/crm/campaigns/${copy.id}`)
        .set(t(lan))
        .send({
          name: 'Tất cả',
          subject: 'Chào',
          body: 'Xin chào',
          segmentIds: [],
        })
        .expect(200);
      const later = new Date(Date.now() + 3600_000).toISOString();
      const s = (
        await http()
          .post(`/api/crm/campaigns/${copy.id}/schedule`)
          .set(t(lan))
          .send({ scheduledAt: later })
          .expect(200)
      ).body as CampaignBody;
      expect(s.status).toBe('scheduled');
      expect((await campaigns.tick(50)).started).toBe(0);
      const c = (
        await http()
          .post(`/api/crm/campaigns/${copy.id}/cancel`)
          .set(t(lan))
          .expect(200)
      ).body as CampaignBody;
      expect(c.status).toBe('cancelled');
      await http()
        .get(`/api/crm/campaigns/${copy.id}`)
        .set(t(minh))
        .expect(404);
    });
  });

  describe('Phòng xem riêng', () => {
    let pv: PvBody;
    const token = (u: string) => /\/pv\/([^?]+)/.exec(u)![1];

    it('chỉ chọn tác phẩm của mình, chưa bị gỡ', async () => {
      await http()
        .post('/api/crm/private-views')
        .set(t(lan))
        .send({ title: 'Riêng', artworks: [{ artworkId: minhArt }] })
        .expect(400);
      await http()
        .post('/api/crm/private-views')
        .set(t(lan))
        .send({ title: 'Riêng', artworks: [{ artworkId: lanArt[2] }] })
        .expect(400);
      pv = (
        await http()
          .post('/api/crm/private-views')
          .set(t(lan))
          .send({
            title: 'Xem trước mùa thu',
            artworks: [
              { artworkId: lanArt[1] },
              { artworkId: lanArt[0], note: 'Bản đẹp nhất' },
            ],
            maxViews: 3,
            showPrices: false,
          })
          .expect(201)
      ).body as PvBody;
      expect(pv.url).toMatch(/^http:\/\/web\.test\/pv\//);
      expect(pv.artworks.map((a) => [a.artworkId, a.purchasable])).toEqual([
        [lanArt[1], false],
        [lanArt[0], true],
      ]);
    });

    it('khách mở link không cần đăng nhập; ẩn giá; hết lượt xem => 410', async () => {
      const open = await http()
        .get(`/api/crm/pv/${token(pv.url)}`)
        .expect(200);
      expect(open.body).toMatchObject({
        locked: false,
        title: 'Xem trước mùa thu',
        showPrices: false,
      });
      expect(
        (open.body as PvBody).artworks.every((a) => a.price === null),
      ).toBe(true);
      await http()
        .get(`/api/crm/pv/${token(pv.url)}`)
        .expect(200);
      await http()
        .get(`/api/crm/pv/${token(pv.url)}`)
        .expect(200);
      await http()
        .get(`/api/crm/pv/${token(pv.url)}`)
        .expect(410);
      expect(
        (
          (await http().get(`/api/crm/private-views/${pv.id}`).set(t(lan)))
            .body as PvBody
        ).status,
      ).toBe('expired');
      await http()
        .get('/api/crm/pv/khong-ton-tai-token-1234567890')
        .expect(404);
    });

    it('nới giới hạn + đặt mật khẩu => mở lại, cần mở khóa', async () => {
      pv = (
        await http()
          .put(`/api/crm/private-views/${pv.id}`)
          .set(t(lan))
          .send({
            title: 'Xem trước mùa thu',
            artworks: [{ artworkId: lanArt[0] }],
            maxViews: null,
            password: 'sen2026',
          })
          .expect(200)
      ).body as PvBody;
      expect(pv).toMatchObject({ status: 'active', hasPassword: true });
      const locked = await http()
        .get(`/api/crm/pv/${token(pv.url)}`)
        .expect(200);
      expect(locked.body).toEqual({
        locked: true,
        title: 'Xem trước mùa thu',
        sellerName: 'Lan',
      });
      await http()
        .post(`/api/crm/pv/${token(pv.url)}/unlock`)
        .send({ password: 'sai' })
        .expect(401);
      const ok = await http()
        .post(`/api/crm/pv/${token(pv.url)}/unlock`)
        .send({ password: 'sen2026' })
        .expect(200);
      expect(ok.body).toMatchObject({ locked: false, sellerSlug: 'lan-e2e' });
    });

    it('mời qua email: mỗi người 1 link, ghi nhận đã xem', async () => {
      mails.length = 0;
      const b = await contactByEmail(lan, binh.email);
      const r = (
        await http()
          .post(`/api/crm/private-views/${pv.id}/invitees`)
          .set(t(lan))
          .send({ contactIds: [b.id], emails: ['Ban.Moi@Example.test'] })
          .expect(200)
      ).body as {
        invited: number;
        emailed: number;
        invitees: { id: string; email: string }[];
      };
      expect(r).toMatchObject({ invited: 2, emailed: 2 });
      expect(mails.map((m) => m.to).sort()).toEqual(
        ['ban.moi@example.test', binh.email].sort(),
      );
      expect(mails[0].text).toContain('mật khẩu');
      expect(mails.find((x) => x.to === binh.email)!.text).toMatch(
        /^Chào Binh,/,
      );
      expect(mails.find((x) => x.to === 'ban.moi@example.test')!.text).toMatch(
        /^Chào bạn,/,
      );
      const preview = (
        await http()
          .get(`/api/crm/private-views/${pv.id}/invite-preview`)
          .set(t(lan))
          .expect(200)
      ).body as { subject: string; html: string };
      expect(preview.subject).toBe('Lời mời xem riêng: Xem trước mùa thu');
      expect(preview.html).toContain('ARTIUM');
      expect(preview.html).toContain('Xem bộ sưu tập');
      await http()
        .get(`/api/crm/private-views/${pv.id}/invite-preview`)
        .set(t(minh))
        .expect(404);
      // Email mới được thêm vào danh bạ
      expect((await contactByEmail(lan, 'ban.moi@example.test')).source).toBe(
        'manual',
      );
      const link = /(http:\/\/web\.test\/pv\/\S+\?i=[0-9a-f-]+)/.exec(
        mails.find((m) => m.to === binh.email)!.text,
      )![1];
      const inviteeId = link.split('?i=')[1];
      await http()
        .post(`/api/crm/pv/${token(link)}/unlock?i=${inviteeId}`)
        .send({ password: 'sen2026' })
        .expect(200);
      const got = (
        await http().get(`/api/crm/private-views/${pv.id}`).set(t(lan))
      ).body as PvBody;
      expect(got).toMatchObject({ inviteeCount: 2, viewedInviteeCount: 1 });
    });

    it('mời cả nhóm: server lấy hết thành viên đang nhận email', async () => {
      const b = await contactByEmail(lan, binh.email);
      const c = await contactByEmail(lan, chi.email);
      const seg = (
        await http()
          .post('/api/crm/segments')
          .set(t(lan))
          .send({
            name: 'Khách sự kiện',
            type: 'static',
            contactIds: [b.id, c.id],
          })
          .expect(201)
      ).body as SegmentBody;
      mails.length = 0;
      const r = (
        await http()
          .post(`/api/crm/private-views/${pv.id}/invitees`)
          .set(t(lan))
          .send({ segmentIds: [seg.id], sendEmail: false })
          .expect(200)
      ).body as {
        invited: number;
        emailed: number;
        invitees: { email: string }[];
      };
      expect(r).toMatchObject({ invited: 2, emailed: 0 });
      expect(r.invitees.map((i) => i.email)).toEqual(
        expect.arrayContaining([chi.email]),
      );
      expect(mails).toHaveLength(0);
      // "Chọn tất cả khách": mọi khách đang nhận email (an + guest đã hủy đăng ký => không mời)
      const all = (
        await http()
          .post(`/api/crm/private-views/${pv.id}/invitees`)
          .set(t(lan))
          .send({ allContacts: true, sendEmail: false })
          .expect(200)
      ).body as { invited: number; invitees: { email: string }[] };
      expect(all.invitees.map((i) => i.email)).not.toContain(an.email);
      expect(all.invitees.map((i) => i.email)).toEqual(
        expect.arrayContaining([binh.email, chi.email, 'ban.moi@example.test']),
      );
      const foreign = (
        await http()
          .post('/api/crm/segments')
          .set(t(minh))
          .send({ name: 'Của Minh', type: 'static' })
          .expect(201)
      ).body as SegmentBody;
      await http()
        .post(`/api/crm/private-views/${pv.id}/invitees`)
        .set(t(lan))
        .send({ segmentIds: [foreign.id] })
        .expect(400);

      // Đổi lựa chọn trong modal mời thành danh sách email (dùng cho mời vào sự kiện)
      const resolve = (body: Record<string, unknown>, u = lan) =>
        http().post('/api/crm/audience/resolve').set(t(u)).send(body);
      const bySeg = (await resolve({ segmentIds: [seg.id] }).expect(200))
        .body as { total: number; recipients: { email: string }[] };
      expect(bySeg.total).toBe(2);
      expect(bySeg.recipients.map((x) => x.email)).toContain(chi.email);
      const everyone = (await resolve({ allContacts: true }).expect(200))
        .body as { total: number; recipients: { email: string }[] };
      expect(everyone.recipients.map((x) => x.email)).not.toContain(an.email);
      expect(everyone.total).toBe(all.invitees.length);
      expect((await resolve({}).expect(200)).body).toEqual({
        recipients: [],
        total: 0,
      });
      await resolve({ segmentIds: [foreign.id] }).expect(400);
      await resolve({ contactIds: [b.id] }, minh).expect(400);
    });

    it('đổi link => link cũ hết hiệu lực; thu hồi => không xem được', async () => {
      const old = token(pv.url);
      const rotated = (
        await http()
          .post(`/api/crm/private-views/${pv.id}/rotate-link`)
          .set(t(lan))
          .expect(200)
      ).body as PvBody;
      expect(token(rotated.url)).not.toBe(old);
      await http().get(`/api/crm/pv/${old}`).expect(404);
      await http()
        .get(`/api/crm/pv/${token(rotated.url)}`)
        .expect(200);
      await http()
        .post(`/api/crm/private-views/${pv.id}/revoke`)
        .set(t(lan))
        .expect(200);
      await http()
        .get(`/api/crm/pv/${token(rotated.url)}`)
        .expect(404);
      await http()
        .get(`/api/crm/private-views/${pv.id}`)
        .set(t(minh))
        .expect(404);
    });
  });
});
