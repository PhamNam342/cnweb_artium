/**
 * E2E bộ lọc trang Khám phá (GET /api/artworks): nhiều tag, khoảng giá, hướng tranh, cỡ tranh, sắp xếp "popular".
 * Tác phẩm được chèn thẳng vào catalog_db với một seller riêng để không lẫn dữ liệu khác.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';

import { configureServiceApp } from '@app/common';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CatalogModule } from '../src/catalog.module';

interface Row {
  title: string;
  price: number | null;
  w: number | null;
  h: number | null;
  likes?: number;
  tags?: string[];
}

const ROWS: Row[] = [
  {
    title: 'Nhỏ dọc',
    price: 1_500_000,
    w: 30,
    h: 40,
    likes: 3,
    tags: ['son-dau'],
  },
  {
    title: 'Vừa ngang',
    price: 8_000_000,
    w: 80,
    h: 60,
    likes: 9,
    tags: ['son-mai'],
  },
  {
    title: 'Lớn vuông',
    price: 25_000_000,
    w: 120,
    h: 120,
    likes: 1,
    tags: ['acrylic'],
  },
  { title: 'Quá khổ', price: 90_000_000, w: 250, h: 180, likes: 0 },
  { title: 'Không kích thước', price: null, w: null, h: null, likes: 5 },
];

describe('Bộ lọc Khám phá (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  const sellerId = randomUUID();
  const http = () => request(app.getHttpServer());

  const titles = async (query: Record<string, string>) => {
    const res = await http()
      .get('/api/artworks')
      .query({ sellerId, pageSize: '50', ...query })
      .expect(200);
    return (res.body as { items: { title: string }[] }).items.map(
      (a) => a.title,
    );
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CatalogModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Catalog');
    await app.init();
    ds = app.get(DataSource);

    for (const [i, r] of ROWS.entries()) {
      const [{ id }] = await ds.query<{ id: string }[]>(
        `INSERT INTO artworks (seller_id, title, price, width_cm, height_cm, like_count,
                               listing_type, status, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'published', now() - make_interval(mins => $8))
         RETURNING id`,
        [
          sellerId,
          r.title,
          r.price,
          r.w,
          r.h,
          r.likes ?? 0,
          r.price === null ? 'display_only' : 'for_sale',
          i,
        ],
      );
      for (const slug of r.tags ?? []) {
        await ds.query(
          `INSERT INTO artwork_tags (artwork_id, tag_id)
           SELECT $1, t.id FROM tags t WHERE t.slug = $2 AND t.seller_id IS NULL`,
          [id, slug],
        );
      }
    }
  });

  afterAll(async () => {
    await ds.query(
      `DELETE FROM artwork_tags WHERE artwork_id IN (SELECT id FROM artworks WHERE seller_id = $1)`,
      [sellerId],
    );
    await ds.query(`DELETE FROM artworks WHERE seller_id = $1`, [sellerId]);
    await app.close();
  });

  it('nhiều tag: tác phẩm có ít nhất một tag', async () => {
    expect(await titles({ tags: 'son-dau,son-mai' })).toEqual([
      'Nhỏ dọc',
      'Vừa ngang',
    ]);
  });

  it('khoảng giá (VND), bỏ tác phẩm không có giá', async () => {
    expect(await titles({ minPrice: '5000000', maxPrice: '30000000' })).toEqual(
      ['Vừa ngang', 'Lớn vuông'],
    );
    expect(await titles({ minPrice: '50000000' })).toEqual(['Quá khổ']);
  });

  it('hướng tranh', async () => {
    expect(await titles({ orientation: 'portrait' })).toEqual(['Nhỏ dọc']);
    expect(await titles({ orientation: 'landscape' })).toEqual([
      'Vừa ngang',
      'Quá khổ',
    ]);
    expect(await titles({ orientation: 'square' })).toEqual(['Lớn vuông']);
  });

  it('cỡ tranh theo cạnh dài nhất', async () => {
    expect(await titles({ size: 'small' })).toEqual(['Nhỏ dọc']);
    expect(await titles({ size: 'medium' })).toEqual(['Vừa ngang']);
    expect(await titles({ size: 'large' })).toEqual(['Lớn vuông']);
    expect(await titles({ size: 'oversized' })).toEqual(['Quá khổ']);
  });

  it('sắp xếp "popular" theo lượt thích', async () => {
    expect(await titles({ sort: 'popular' })).toEqual([
      'Vừa ngang',
      'Không kích thước',
      'Nhỏ dọc',
      'Lớn vuông',
      'Quá khổ',
    ]);
  });

  it('tham số sai => 400', async () => {
    await http()
      .get('/api/artworks')
      .query({ orientation: 'tron' })
      .expect(400);
    await http().get('/api/artworks').query({ size: 'xxl' }).expect(400);
    await http().get('/api/artworks').query({ minPrice: '-1' }).expect(400);
    await http().get('/api/artworks').query({ tags: 'son dau' }).expect(400);
  });
});
