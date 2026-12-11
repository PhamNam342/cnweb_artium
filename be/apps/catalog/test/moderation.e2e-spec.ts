/**
 * E2E kiểm duyệt tác phẩm: admin ẩn / hiện lại, người bán thấy lý do và không đăng lại được,
 * tài khoản nghệ sĩ bị khóa (seller_summaries.is_active) => ẩn mọi tác phẩm, không giữ hàng được.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';
process.env.CLOUDINARY_FOLDER = 'artium';

import { configureServiceApp, UserRole } from '@app/common';
import {
  CommerceEvents,
  EventEnvelope,
  IdentityEvents,
  SellerProfileUpsertedPayload,
} from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CatalogModule } from '../src/catalog.module';
import { OrderEventsConsumer } from '../src/reservations/order-events.consumer';
import { SellerSummaryConsumer } from '../src/sellers/seller-summary.consumer';

interface ArtworkBody {
  id: string;
  status: string;
  moderation?: { reason: string | null } | null;
  sellerActive?: boolean;
}
interface PageBody<T> {
  items: T[];
  total: number;
}

describe('Moderation (e2e, catalog)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const stamp = Date.now();
  const seller = { id: randomUUID(), slug: `kd-${stamp}` };
  const admin = { id: randomUUID() };
  const buyer = randomUUID();
  const created: string[] = [];
  const http = () => request(app.getHttpServer());
  const tok = (id: string, role: UserRole) => ({
    Authorization: `Bearer ${jwt.sign({ sub: id, email: `${id}@t.test`, role, ev: true })}`,
  });
  const asAdmin = () => tok(admin.id, UserRole.Admin);
  const asSeller = () => tok(seller.id, UserRole.Seller);

  const artwork = async (title: string, status = 'published') => {
    const id = randomUUID();
    created.push(id);
    await ds.query(
      `INSERT INTO artworks (id, seller_id, title, listing_type, price, quantity_total, quantity_available, status, published_at)
       VALUES ($1, $2, $3, 'for_sale', 2000000, 1, 1, $4, now())`,
      [id, seller.id, title, status],
    );
    await ds.query(
      `INSERT INTO artwork_images (artwork_id, public_id, version, width, height, format, bytes, position)
       VALUES ($1, $2, 1, 800, 600, 'jpg', 1000, 0)`,
      [id, `artium/test/${id}`],
    );
    return id;
  };
  const publicIds = async () =>
    (
      (
        await http()
          .get(`/api/artworks?sellerSlug=${seller.slug}&pageSize=50`)
          .expect(200)
      ).body as PageBody<ArtworkBody>
    ).items.map((a) => a.id);
  const lastEvent = async (id: string) =>
    (
      await ds.query<
        { event_type: string; payload: { status: string; reason?: string } }[]
      >(
        `SELECT event_type, payload FROM outbox WHERE aggregate_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [id],
      )
    )[0];
  const sellerEvent = (
    ownerActive: boolean,
  ): EventEnvelope<SellerProfileUpsertedPayload> => ({
    id: randomUUID(),
    type: IdentityEvents.SellerProfileUpserted,
    source: 'identity',
    occurredAt: new Date().toISOString(),
    payload: {
      sellerId: seller.id,
      profileId: randomUUID(),
      slug: seller.slug,
      displayName: 'Xưởng kiểm duyệt',
      avatarUrl: null,
      isVerified: false,
      ownerActive,
    },
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CatalogModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Catalog');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    await app.get(SellerSummaryConsumer).handle(sellerEvent(true));
  });

  afterAll(async () => {
    await ds.query(
      `DELETE FROM artwork_reservations WHERE artwork_id = ANY($1)`,
      [created],
    );
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [
      created,
    ]);
    await ds.query(`DELETE FROM artworks WHERE id = ANY($1)`, [created]);
    await ds.query(`DELETE FROM seller_summaries WHERE seller_id = $1`, [
      seller.id,
    ]);
    await app.close();
  });

  it('chỉ admin, ẩn bắt buộc lý do', async () => {
    const id = await artwork('Tranh A');
    await http().get('/api/admin/artworks').set(asSeller()).expect(403);
    await http()
      .patch(`/api/admin/artworks/${id}/moderation`)
      .set(asAdmin())
      .send({ hidden: true })
      .expect(400);
    await http()
      .patch(`/api/admin/artworks/${randomUUID()}/moderation`)
      .set(asAdmin())
      .send({ hidden: true, reason: 'Vi phạm bản quyền' })
      .expect(404);
  });

  it('ẩn: biến mất khỏi công khai, phát archived(moderated), người bán thấy lý do, không đăng lại được; hiện lại thì trở lại', async () => {
    const id = await artwork('Tranh chép');
    const keep = await artwork('Tranh thật');
    expect(await publicIds()).toEqual(expect.arrayContaining([id, keep]));

    const hidden = (
      await http()
        .patch(`/api/admin/artworks/${id}/moderation`)
        .set(asAdmin())
        .send({ hidden: true, reason: 'Vi phạm bản quyền' })
        .expect(200)
    ).body as ArtworkBody;
    expect(hidden.moderation).toMatchObject({ reason: 'Vi phạm bản quyền' });

    const ids = await publicIds();
    expect(ids).toContain(keep);
    expect(ids).not.toContain(id);
    await http().get(`/api/artworks/${id}`).expect(404);
    expect(await lastEvent(id)).toMatchObject({
      event_type: 'catalog.artwork.archived',
      payload: { status: 'archived', reason: 'moderated' },
    });

    const mine = (
      await http().get(`/api/artworks/${id}`).set(asSeller()).expect(200)
    ).body as ArtworkBody;
    expect(mine.moderation).toMatchObject({ reason: 'Vi phạm bản quyền' });

    // Sửa khi đang bị ẩn không phát event "công khai" ra ngoài
    await http()
      .patch(`/api/artworks/${id}`)
      .set(asSeller())
      .send({ title: 'Tranh chép (sửa)' })
      .expect(200);
    expect((await lastEvent(id)).event_type).toBe('catalog.artwork.archived');
    await http()
      .post(`/api/artworks/${id}/unpublish`)
      .set(asSeller())
      .expect(200);
    const republish = await http()
      .post(`/api/artworks/${id}/publish`)
      .set(asSeller())
      .expect(403);
    expect((republish.body as { message: string }).message).toContain(
      'Vi phạm bản quyền',
    );

    const list = (
      await http()
        .get(
          `/api/admin/artworks?moderation=hidden&q=${encodeURIComponent('Xưởng kiểm duyệt')}`,
        )
        .set(asAdmin())
        .expect(200)
    ).body as PageBody<ArtworkBody>;
    expect(list.items.map((a) => a.id)).toEqual([id]);

    await http()
      .patch(`/api/admin/artworks/${id}/moderation`)
      .set(asAdmin())
      .send({ hidden: false })
      .expect(200);
    await http()
      .post(`/api/artworks/${id}/publish`)
      .set(asSeller())
      .expect(200);
    expect(await publicIds()).toContain(id);
  });

  it('nghệ sĩ bị khóa: ẩn mọi tác phẩm, không giữ hàng được; mở khóa thì hiện lại', async () => {
    const id = await artwork('Tranh của người bị khóa');
    await app.get(SellerSummaryConsumer).handle(sellerEvent(false));
    expect(await publicIds()).toEqual([]);
    await http().get(`/api/artworks/${id}`).expect(404);
    const stats = (
      await http()
        .get(`/api/artworks/stats?sellerSlug=${seller.slug}`)
        .expect(200)
    ).body as { artworkCount: number };
    expect(stats.artworkCount).toBe(0);
    const admins = (
      await http()
        .get(`/api/admin/artworks?sellerId=${seller.id}`)
        .set(asAdmin())
        .expect(200)
    ).body as PageBody<ArtworkBody>;
    expect(admins.items.every((a) => a.sellerActive === false)).toBe(true);

    const orderId = randomUUID();
    await app.get(OrderEventsConsumer).handle({
      id: randomUUID(),
      type: CommerceEvents.OrderCreated,
      source: 'commerce',
      occurredAt: new Date().toISOString(),
      payload: {
        orderId,
        orderNumber: `ART-KD-${stamp}`,
        buyerId: buyer,
        items: [
          {
            artworkId: id,
            sellerId: seller.id,
            quantity: 1,
            unitPrice: 2_000_000,
          },
        ],
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      },
    });
    const [res] = await ds.query<
      { event_type: string; payload: { problems: { reason: string }[] } }[]
    >(`SELECT event_type, payload FROM outbox WHERE aggregate_id = $1`, [
      orderId,
    ]);
    expect(res.event_type).toBe('catalog.reservation.failed');
    expect(res.payload.problems[0].reason).toBe('Tác phẩm không còn mở bán');
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = $1`, [orderId]);

    await app.get(SellerSummaryConsumer).handle(sellerEvent(true));
    expect(await publicIds()).toContain(id);
  });

  it('thống kê', async () => {
    const s = (
      await http()
        .get('/api/admin/artworks/stats?days=7')
        .set(asAdmin())
        .expect(200)
    ).body as {
      total: number;
      daily: { published: number }[];
      newInPeriod: number;
    };
    expect(s.daily).toHaveLength(7);
    expect(s.daily[6].published).toBeGreaterThanOrEqual(3);
    expect(s.newInPeriod).toBeGreaterThanOrEqual(3);
  });
});
