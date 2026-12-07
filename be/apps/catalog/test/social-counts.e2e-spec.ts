/**
 * E2E: catalog nhận social.comment.changed và cập nhật artworks.comment_count (issue 02).
 * Chạy trên catalog_db thật (CATALOG_DATABASE_URL trong be/.env, đã migrate); consumer gọi thẳng handle().
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';
process.env.CLOUDINARY_FOLDER = 'artium';

import {
  EventEnvelope,
  SocialCountChangedPayload,
  SocialEvents,
} from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CatalogModule } from '../src/catalog.module';
import { SocialCountsConsumer } from '../src/social/social-counts.consumer';

const envelope = (
  targetType: SocialCountChangedPayload['targetType'],
  targetId: string,
  count: number,
): EventEnvelope<SocialCountChangedPayload> => ({
  id: randomUUID(),
  type: SocialEvents.CommentChanged,
  source: 'social',
  occurredAt: new Date().toISOString(),
  payload: { targetType, targetId, targetOwnerId: randomUUID(), count },
});

describe('Catalog social counts (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let consumer: SocialCountsConsumer;
  const artworkId = randomUUID();

  const commentCount = async () => {
    const [row] = await ds.query<{ comment_count: number }[]>(
      `SELECT comment_count FROM artworks WHERE id = $1`,
      [artworkId],
    );
    return row.comment_count;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CatalogModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    consumer = app.get(SocialCountsConsumer);
    await ds.query(
      `INSERT INTO artworks (id, seller_id, title) VALUES ($1, $2, 'Đếm bình luận')`,
      [artworkId, randomUUID()],
    );
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM artworks WHERE id = $1`, [artworkId]);
    await app.close();
  });

  it('social.comment.changed đổi commentCount của tác phẩm', async () => {
    expect(await commentCount()).toBe(0);
    await expect(
      consumer.handle(envelope('artwork', artworkId, 3)),
    ).resolves.toBe(true);
    expect(await commentCount()).toBe(3);
  });

  it('nhận trùng event thì bỏ qua; số mới nhất ghi đè (không cộng dồn)', async () => {
    const e = envelope('artwork', artworkId, 5);
    await expect(consumer.handle(e)).resolves.toBe(true);
    await expect(consumer.handle(e)).resolves.toBe(false);
    expect(await commentCount()).toBe(5);
    await consumer.handle(envelope('artwork', artworkId, 4));
    expect(await commentCount()).toBe(4);
  });

  it('social.reaction.changed đổi likeCount, không đụng commentCount', async () => {
    await expect(
      consumer.handle({
        ...envelope('artwork', artworkId, 7),
        type: SocialEvents.ReactionChanged,
      }),
    ).resolves.toBe(true);
    const [row] = await ds.query<{ like_count: number }[]>(
      `SELECT like_count FROM artworks WHERE id = $1`,
      [artworkId],
    );
    expect(row.like_count).toBe(7);
    expect(await commentCount()).toBe(4);
  });

  it('bỏ qua đối tượng không phải tác phẩm', async () => {
    await expect(
      consumer.handle(envelope('moment', artworkId, 99)),
    ).resolves.toBe(false);
    expect(await commentCount()).toBe(4);
  });
});
