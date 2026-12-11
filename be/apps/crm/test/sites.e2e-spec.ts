/**
 * E2E trang portfolio: nghệ sĩ cấu hình + xuất bản, trang công khai, đăng ký bản tin vào danh bạ.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CAMPAIGN_WORKER_ENABLED = 'false';
process.env.SMTP_HOST = '';
process.env.CRM_LINK_SECRET = 'e2e-crm-link-secret-0123456789';

import { configureServiceApp, UserRole } from '@app/common';
import { IdentityEvents } from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CrmModule } from '../src/crm.module';
import { CrmEventsConsumer } from '../src/sync/crm-events.consumer';

interface SiteBody {
  slug: string | null;
  isPublished: boolean;
  template: string;
  accentColor: string;
  featuredArtworkIds: string[];
  subscribers: number;
  publishedAt: string | null;
}
interface PublicSite {
  name: string;
  hero: { id: string } | null;
  featured: { id: string; price: number | null }[];
  newsletter: { enabled: boolean };
}

describe('Portfolio site (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let consumer: CrmEventsConsumer;
  const seller = randomUUID();
  const other = randomUUID();
  const slug = `site-${Date.now()}`;
  const arts = [randomUUID(), randomUUID(), randomUUID()];
  const foreign = randomUUID();
  const t = (id: string, role = UserRole.Seller) => ({
    Authorization: `Bearer ${jwt.sign({ sub: id, email: `${id}@t.test`, role, ev: true })}`,
  });
  const http = () => request(app.getHttpServer());
  const base = {
    isPublished: false,
    template: 'gallery',
    accentColor: '#E4572E',
    headline: '  Sơn mài & lụa  ',
    about: 'Giới thiệu',
    heroArtworkId: arts[0],
    featuredArtworkIds: [arts[1], arts[2], arts[1]],
    showPrices: true,
    newsletterEnabled: true,
    newsletterTitle: 'Nhận tin triển lãm mới',
    contactEmail: 'lan@studio.vn',
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CrmModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Crm');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    consumer = app.get(CrmEventsConsumer);
    await ds.query(
      `INSERT INTO user_summaries (user_id, email, full_name, seller_slug, updated_at)
       VALUES ($1, 'lan@t.test', 'Lan Nguyễn', $2, now()), ($3, 'x@t.test', 'X', NULL, now())`,
      [seller, slug, other],
    );
    await ds.query(
      `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, price, status, is_public, updated_at)
       VALUES ($1, $5, 'Sen', 'https://img/1.jpg', 1000000, 'published', true, now()),
              ($2, $5, 'Phố', NULL, 2000000, 'sold_out', true, now()),
              ($3, $5, 'Nháp', NULL, 3000000, 'draft', false, now()),
              ($4, $6, 'Của người khác', NULL, 1, 'published', true, now())`,
      [...arts, foreign, seller, other],
    );
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM portfolio_sites WHERE seller_id = ANY($1)`, [
      [seller, other],
    ]);
    await ds.query(`DELETE FROM contacts WHERE seller_id = $1`, [seller]);
    await ds.query(`DELETE FROM artwork_summaries WHERE seller_id = ANY($1)`, [
      [seller, other],
    ]);
    await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
      [seller, other],
    ]);
    await app.close();
  });

  it('chưa cấu hình => mặc định; chỉ nghệ sĩ; chọn tác phẩm của người khác bị chặn', async () => {
    await http().get('/api/crm/site').expect(401);
    await http()
      .get('/api/crm/site')
      .set(t(seller, UserRole.Collector))
      .expect(403);
    const empty = (await http().get('/api/crm/site').set(t(seller)).expect(200))
      .body as SiteBody;
    expect(empty).toMatchObject({
      slug,
      isPublished: false,
      template: 'classic',
      subscribers: 0,
    });
    await http()
      .put('/api/crm/site')
      .set(t(seller))
      .send({ ...base, featuredArtworkIds: [foreign] })
      .expect(400);
    await http()
      .put('/api/crm/site')
      .set(t(seller))
      .send({ ...base, accentColor: 'red' })
      .expect(400);
    // Không có slug nghệ sĩ thì không xuất bản được.
    await http()
      .put('/api/crm/site')
      .set(t(other))
      .send({
        ...base,
        heroArtworkId: null,
        featuredArtworkIds: [],
        isPublished: true,
      })
      .expect(400);
  });

  it('lưu nháp chưa công khai; xuất bản => trang công khai chỉ có tác phẩm công khai', async () => {
    const draft = (
      await http().put('/api/crm/site').set(t(seller)).send(base).expect(200)
    ).body as SiteBody;
    expect(draft).toMatchObject({
      isPublished: false,
      accentColor: '#e4572e',
      featuredArtworkIds: [arts[1], arts[2]],
      publishedAt: null,
    });
    await http().get(`/api/crm/sites/${slug}`).expect(404);

    const pub = (
      await http()
        .put('/api/crm/site')
        .set(t(seller))
        .send({ ...base, isPublished: true })
        .expect(200)
    ).body as SiteBody;
    expect(pub.isPublished).toBe(true);
    expect(pub.publishedAt).not.toBeNull();

    const site = (await http().get(`/api/crm/sites/${slug}`).expect(200))
      .body as PublicSite & { headline: string };
    expect(site).toMatchObject({
      name: 'Lan Nguyễn',
      headline: 'Sơn mài & lụa',
      hero: { id: arts[0] },
      newsletter: { enabled: true },
    });
    // Bản nháp (không công khai) bị lọc.
    expect(site.featured).toEqual([
      expect.objectContaining({ id: arts[1], price: 2_000_000 }),
    ]);

    await http()
      .put('/api/crm/site')
      .set(t(seller))
      .send({ ...base, isPublished: true, showPrices: false })
      .expect(200);
    const noPrice = (await http().get(`/api/crm/sites/${slug}`).expect(200))
      .body as PublicSite;
    expect(noPrice.featured[0].price).toBeNull();
  });

  it('đăng ký bản tin => vào danh bạ (website, nhãn bản tin); đăng ký lại không trùng, mở lại người đã hủy', async () => {
    await http()
      .post(`/api/crm/sites/${slug}/subscribe`)
      .send({ email: 'khong-hop-le' })
      .expect(400);
    await http()
      .post(`/api/crm/sites/${slug}/subscribe`)
      .send({ email: ' Fan@Mail.VN ', fullName: 'Fan' })
      .expect(200);
    await ds.query(
      `UPDATE contacts SET status = 'unsubscribed' WHERE seller_id = $1 AND email = 'fan@mail.vn'`,
      [seller],
    );
    await http()
      .post(`/api/crm/sites/${slug}/subscribe`)
      .send({ email: 'fan@mail.vn' })
      .expect(200);
    // Bẫy bot: điền ô ẩn => trả ok nhưng không lưu.
    await http()
      .post(`/api/crm/sites/${slug}/subscribe`)
      .send({ email: 'bot@spam.vn', website: 'http://spam' })
      .expect(200);

    const rows = await ds.query<
      {
        email: string;
        source: string;
        status: string;
        tags: string[];
        full_name: string;
      }[]
    >(
      `SELECT email, source, status, tags, full_name FROM contacts WHERE seller_id = $1`,
      [seller],
    );
    expect(rows).toEqual([
      {
        email: 'fan@mail.vn',
        source: 'website',
        status: 'active',
        tags: ['bản tin'],
        full_name: 'Fan',
      },
    ]);
    const mine = (await http().get('/api/crm/site').set(t(seller)).expect(200))
      .body as SiteBody;
    expect(mine.subscribers).toBe(1);
  });

  it('tắt bản tin => không nhận đăng ký; nghệ sĩ bị khóa => trang ẩn', async () => {
    await http()
      .put('/api/crm/site')
      .set(t(seller))
      .send({ ...base, isPublished: true, newsletterEnabled: false })
      .expect(200);
    await http()
      .post(`/api/crm/sites/${slug}/subscribe`)
      .send({ email: 'a@b.vn' })
      .expect(400);

    await consumer.handle({
      id: randomUUID(),
      type: IdentityEvents.SellerProfileUpserted,
      source: 'identity',
      occurredAt: new Date().toISOString(),
      payload: { sellerId: seller, slug, ownerActive: false },
    });
    await http().get(`/api/crm/sites/${slug}`).expect(404);
    await consumer.handle({
      id: randomUUID(),
      type: IdentityEvents.SellerProfileUpserted,
      source: 'identity',
      occurredAt: new Date().toISOString(),
      payload: { sellerId: seller, slug, ownerActive: true },
    });
    await http().get(`/api/crm/sites/${slug}`).expect(200);
  });
});
