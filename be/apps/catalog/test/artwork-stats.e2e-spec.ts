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

import { configureServiceApp } from '@app/common';
import { INestApplication } from '@nestjs/common';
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
});
