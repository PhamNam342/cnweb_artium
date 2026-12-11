/**
 * E2E thống kê công khai theo nghệ sĩ: GET /api/artworks/stats?sellerSlug=.
 * Chạy trên catalog_db thật (CATALOG_DATABASE_URL trong be/.env, đã migrate).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';
process.env.CLOUDINARY_FOLDER = 'artium';

import { configureServiceApp, UserRole } from '@app/common';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CatalogModule } from '../src/catalog.module';

interface StatsBody {
  artworkCount: number;
  soldCount: number;
  likeCount: number;
  commentCount: number;
}

describe('Artwork stats (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const bearer = (id: string, role: UserRole) => ({
    Authorization: `Bearer ${jwt.sign({ sub: id, email: `${id}@t.test`, role, ev: true })}`,
  });
  const sellerIds: string[] = [];

  const createSeller = async (slug: string) => {
    const id = randomUUID();
    sellerIds.push(id);
    await ds.query(
      `INSERT INTO seller_summaries (seller_id, slug, display_name, avatar_url, is_verified, updated_at)
       VALUES ($1, $2, 'Nghệ sĩ thử', NULL, true, now())`,
      [id, slug],
    );
    return id;
  };

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CatalogModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Catalog');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    if (sellerIds.length) {
      await ds.query(`DELETE FROM artworks WHERE seller_id = ANY($1)`, [
        sellerIds,
      ]);
      await ds.query(`DELETE FROM seller_summaries WHERE seller_id = ANY($1)`, [
        sellerIds,
      ]);
    }
    await app.close();
  });

  it('công khai (không cần đăng nhập), chỉ tính published/sold_out chưa xóa và tổng hợp > 50 tác phẩm', async () => {
    const slug = `artist-stats-${Date.now()}`;
    const sellerId = await createSeller(slug);

    // 52 tác phẩm published (like_count = 2, comment_count = 1)
    for (let i = 0; i < 52; i++) {
      await ds.query(
        `INSERT INTO artworks (seller_id, title, status, listing_type, like_count, comment_count)
         VALUES ($1, $2, 'published', 'for_sale', 2, 1)`,
        [sellerId, `Tranh ${i}`],
      );
    }
    // 2 tác phẩm sold_out + 1 tác phẩm published với listing_type = 'sold'
    await ds.query(
      `INSERT INTO artworks (seller_id, title, status, listing_type, like_count, comment_count)
       VALUES ($1, 'Hết 1', 'sold_out', 'for_sale', 5, 3),
              ($1, 'Hết 2', 'sold_out', 'sold', 4, 2),
              ($1, 'Đã bán lưu trữ', 'published', 'sold', 1, 0)`,
      [sellerId],
    );
    // Không tính: draft, archived, đã xóa mềm
    await ds.query(
      `INSERT INTO artworks (seller_id, title, status, listing_type, like_count, comment_count, deleted_at)
       VALUES ($1, 'Nháp', 'draft', 'for_sale', 99, 99, NULL),
              ($1, 'Lưu trữ', 'archived', 'for_sale', 99, 99, NULL),
              ($1, 'Đã xóa', 'published', 'for_sale', 99, 99, now())`,
      [sellerId],
    );

    const res = await http()
      .get(`/api/artworks/stats?sellerSlug=${slug}`)
      .expect(200);
    expect(res.body as StatsBody).toEqual({
      artworkCount: 55,
      soldCount: 3,
      likeCount: 52 * 2 + 5 + 4 + 1,
      commentCount: 52 * 1 + 3 + 2,
    });
  });

  it('slug không tồn tại trả về 0; thiếu sellerSlug trả về 400', async () => {
    const empty = await http()
      .get('/api/artworks/stats?sellerSlug=khong-ton-tai-123')
      .expect(200);
    expect(empty.body as StatsBody).toEqual({
      artworkCount: 0,
      soldCount: 0,
      likeCount: 0,
      commentCount: 0,
    });

    await http().get('/api/artworks/stats').expect(400);
    await http().get('/api/artworks/stats?sellerSlug=   ').expect(400);
  });

  it('Summary của nghệ sĩ: đếm lượt xem (không tính chủ), theo trạng thái, theo ngày, xem nhiều nhất', async () => {
    const sellerId = await createSeller(`artist-summary-${Date.now()}`);
    const viewer = randomUUID();
    const [a] = await ds.query<{ id: string }[]>(
      `INSERT INTO artworks (seller_id, title, status, listing_type, like_count, comment_count)
       VALUES ($1, 'Được xem', 'published', 'for_sale', 3, 2) RETURNING id`,
      [sellerId],
    );
    const [b] = await ds.query<{ id: string }[]>(
      `INSERT INTO artworks (seller_id, title, status, listing_type)
       VALUES ($1, 'Ít xem', 'published', 'for_sale') RETURNING id`,
      [sellerId],
    );
    await ds.query(
      `INSERT INTO artworks (seller_id, title, status, listing_type)
       VALUES ($1, 'Nháp', 'draft', 'for_sale'), ($1, 'Hết', 'sold_out', 'for_sale')`,
      [sellerId],
    );

    await http().get(`/api/artworks/${a.id}`).expect(200);
    await http().get(`/api/artworks/${a.id}`).expect(200);
    await http()
      .get(`/api/artworks/${a.id}`)
      .set(bearer(viewer, UserRole.Collector))
      .expect(200);
    await http().get(`/api/artworks/${b.id}`).expect(200);
    // Chủ tác phẩm xem không được tính.
    await http()
      .get(`/api/artworks/${a.id}`)
      .set(bearer(sellerId, UserRole.Seller))
      .expect(200);

    await http()
      .get('/api/artworks/mine/summary')
      .set(bearer(viewer, UserRole.Collector))
      .expect(403);
    const res = await http()
      .get('/api/artworks/mine/summary?days=7')
      .set(bearer(sellerId, UserRole.Seller))
      .expect(200);
    const body = res.body as {
      counts: Record<string, number>;
      totalViews: number;
      viewsInPeriod: number;
      totalLikes: number;
      daily: { views: number }[];
      topViewed: { id: string; views: number }[];
    };
    expect(body.counts).toEqual({
      total: 4,
      published: 2,
      soldOut: 1,
      drafts: 1,
      hidden: 0,
    });
    expect(body.totalViews).toBe(4);
    expect(body.viewsInPeriod).toBe(4);
    expect(body.totalLikes).toBe(3);
    expect(body.daily).toHaveLength(7);
    expect(body.topViewed.map((x) => [x.id, x.views])).toEqual([
      [a.id, 3],
      [b.id, 1],
    ]);
    await http()
      .get('/api/artworks/mine/summary?days=400')
      .set(bearer(sellerId, UserRole.Seller))
      .expect(400);
  });

  it('số liệu toàn sàn: chỉ tính tác phẩm công khai, giá trung bình tác phẩm đang bán', async () => {
    const before = (
      await http().get('/api/artworks/stats/platform').expect(200)
    ).body as { artworkCount: number; soldCount: number; artistCount: number };
    const sellerId = await createSeller(`platform-${Date.now()}`);
    await ds.query(
      `INSERT INTO artworks (seller_id, title, status, listing_type, price)
       VALUES ($1, 'A', 'published', 'for_sale', 1000000),
              ($1, 'B', 'sold_out', 'for_sale', 3000000),
              ($1, 'Nháp', 'draft', 'for_sale', 9000000)`,
      [sellerId],
    );
    const after = (await http().get('/api/artworks/stats/platform').expect(200))
      .body as {
      artworkCount: number;
      soldCount: number;
      artistCount: number;
      averagePrice: number;
    };
    expect(after.artworkCount - before.artworkCount).toBe(2);
    expect(after.soldCount - before.soldCount).toBe(1);
    expect(after.artistCount - before.artistCount).toBe(1);
    expect(after.averagePrice).toBeGreaterThan(0);
  });
});
