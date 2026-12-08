/**
 * E2E: catalog giữ / chốt / nhả hàng theo event đơn hàng của commerce.
 * Chạy trên catalog_db thật; consumer gọi thẳng handle() (không cần RabbitMQ).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';
process.env.CLOUDINARY_FOLDER = 'artium';

import {
  CatalogEvents,
  CommerceEvents,
  EventEnvelope,
  OrderLinePayload,
  ReservationResultPayload,
} from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CatalogModule } from '../src/catalog.module';
import { OrderEventsConsumer } from '../src/reservations/order-events.consumer';
import { ReservationsService } from '../src/reservations/reservations.service';

const seller = randomUUID();
const buyer = randomUUID();

const env = <T>(type: string, payload: T): EventEnvelope<T> => ({
  id: randomUUID(),
  type,
  source: 'commerce',
  occurredAt: new Date().toISOString(),
  payload,
});

describe('Catalog reservations (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let consumer: OrderEventsConsumer;
  let service: ReservationsService;
  const created: string[] = [];

  const artwork = async (
    opts: {
      qty?: number;
      price?: number;
      status?: string;
      listing?: string;
      owner?: string;
    } = {},
  ) => {
    const id = randomUUID();
    created.push(id);
    await ds.query(
      `INSERT INTO artworks (id, seller_id, title, listing_type, price, quantity_total, quantity_available, status, published_at)
       VALUES ($1, $2, 'Tranh giữ hàng', $3, $4, $5, $5, $6, now())`,
      [
        id,
        opts.owner ?? seller,
        opts.listing ?? 'for_sale',
        opts.price ?? 1_000_000,
        opts.qty ?? 1,
        opts.status ?? 'published',
      ],
    );
    return id;
  };
  const row = async (id: string) =>
    (
      await ds.query<{ status: string; quantity_available: number }[]>(
        `SELECT status, quantity_available FROM artworks WHERE id = $1`,
        [id],
      )
    )[0];
  const reservations = (orderId: string) =>
    ds.query<{ status: string; quantity: number }[]>(
      `SELECT status, quantity FROM artwork_reservations WHERE order_id = $1`,
      [orderId],
    );
  const outbox = (orderId: string) =>
    ds.query<{ event_type: string; payload: ReservationResultPayload }[]>(
      `SELECT event_type, payload FROM outbox WHERE aggregate_id = $1 ORDER BY created_at`,
      [orderId],
    );
  const created_ = (
    orderId: string,
    items: OrderLinePayload[],
    expiresAt = new Date(Date.now() + 15 * 60_000),
  ) =>
    env(CommerceEvents.OrderCreated, {
      orderId,
      orderNumber: `ART-T-${orderId.slice(0, 6)}`,
      buyerId: buyer,
      items,
      expiresAt: expiresAt.toISOString(),
    });
  const line = (
    artworkId: string,
    quantity = 1,
    unitPrice = 1_000_000,
  ): OrderLinePayload => ({
    artworkId,
    sellerId: seller,
    quantity,
    unitPrice,
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CatalogModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    consumer = app.get(OrderEventsConsumer);
    service = app.get(ReservationsService);
  });

  afterAll(async () => {
    if (created.length) {
      await ds.query(
        `DELETE FROM artwork_reservations WHERE artwork_id = ANY($1)`,
        [created],
      );
      await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [
        created,
      ]);
      await ds.query(`DELETE FROM artworks WHERE id = ANY($1)`, [created]);
    }
    await app.close();
  });

  it('giữ hàng: trừ số lượng, hết thì chuyển "hết hàng", báo succeeded', async () => {
    const a = await artwork({ qty: 1 });
    const b = await artwork({ qty: 3 });
    const orderId = randomUUID();
    await expect(
      consumer.handle(created_(orderId, [line(a), line(b, 2)])),
    ).resolves.toBe(true);
    expect(await row(a)).toMatchObject({
      status: 'sold_out',
      quantity_available: 0,
    });
    expect(await row(b)).toMatchObject({
      status: 'published',
      quantity_available: 1,
    });
    expect(await reservations(orderId)).toHaveLength(2);
    const events = await outbox(orderId);
    expect(events.map((e) => e.event_type)).toEqual([
      CatalogEvents.ReservationSucceeded,
    ]);
    const snapshots = await ds.query<unknown[]>(
      `SELECT 1 FROM outbox WHERE aggregate_id = ANY($1) AND event_type = $2`,
      [[a, b], CatalogEvents.ArtworkUpdated],
    );
    expect(snapshots.length).toBe(2);
  });

  it('nhận lại cùng event không giữ thêm', async () => {
    const a = await artwork({ qty: 3 });
    const orderId = randomUUID();
    const e = created_(orderId, [line(a)]);
    await consumer.handle(e);
    await expect(consumer.handle(e)).resolves.toBe(false);
    expect((await row(a)).quantity_available).toBe(2);
  });

  it('một món không hợp lệ => không giữ món nào, báo failed kèm lý do', async () => {
    const ok = await artwork({ qty: 2 });
    const priceChanged = await artwork({ price: 2_000_000 });
    const draft = await artwork({ status: 'draft' });
    const tooFew = await artwork({ qty: 1 });
    const orderId = randomUUID();
    await consumer.handle(
      created_(orderId, [
        line(ok),
        line(priceChanged),
        line(draft),
        line(tooFew, 2),
      ]),
    );
    expect((await row(ok)).quantity_available).toBe(2);
    expect(await reservations(orderId)).toHaveLength(0);
    const [e] = await outbox(orderId);
    expect(e.event_type).toBe(CatalogEvents.ReservationFailed);
    expect(e.payload.problems).toEqual([
      { artworkId: priceChanged, reason: 'Giá tác phẩm vừa thay đổi' },
      { artworkId: draft, reason: 'Tác phẩm không còn mở bán' },
      { artworkId: tooFew, reason: 'Chỉ còn 1 bản' },
    ]);
  });

  it('không cho mua tác phẩm của chính mình; tác phẩm đã hết => "đã hết hàng"', async () => {
    const own = await artwork({ owner: buyer });
    const sold = await artwork({ qty: 1 });
    await consumer.handle(created_(randomUUID(), [line(sold)]));
    const orderId = randomUUID();
    await consumer.handle(
      created_(orderId, [{ ...line(own), sellerId: buyer }, line(sold)]),
    );
    const [e] = await outbox(orderId);
    expect(e.payload.problems?.map((p) => p.reason)).toEqual([
      'Không thể mua tác phẩm của chính mình',
      'Tác phẩm đã hết hàng',
    ]);
  });

  it('đã thanh toán => confirmed; hủy sau đó không trả hàng', async () => {
    const a = await artwork({ qty: 1 });
    const orderId = randomUUID();
    const items = [line(a)];
    await consumer.handle(created_(orderId, items));
    await consumer.handle(
      env(CommerceEvents.OrderPaid, {
        orderId,
        orderNumber: 'X',
        buyerId: buyer,
        totalAmount: 1_000_000,
        paidAt: new Date().toISOString(),
        items,
        sellerIds: [seller],
      }),
    );
    expect(await reservations(orderId)).toEqual([
      { status: 'confirmed', quantity: 1 },
    ]);
    await consumer.handle(
      env(CommerceEvents.OrderCancelled, {
        orderId,
        orderNumber: 'X',
        buyerId: buyer,
        reason: 'x',
        items,
      }),
    );
    expect(await row(a)).toMatchObject({
      status: 'sold_out',
      quantity_available: 0,
    });
  });

  it('hủy đơn => nhả hàng, mở bán lại', async () => {
    const a = await artwork({ qty: 1 });
    const orderId = randomUUID();
    const items = [line(a)];
    await consumer.handle(created_(orderId, items));
    expect((await row(a)).status).toBe('sold_out');
    await consumer.handle(
      env(CommerceEvents.OrderCancelled, {
        orderId,
        orderNumber: 'X',
        buyerId: buyer,
        reason: 'Hết hạn',
        items,
      }),
    );
    expect(await row(a)).toMatchObject({
      status: 'published',
      quantity_available: 1,
    });
    expect(await reservations(orderId)).toEqual([
      { status: 'released', quantity: 1 },
    ]);
  });

  it('lưới an toàn: giữ chỗ quá hạn (cộng thời gian chờ) tự được nhả', async () => {
    const a = await artwork({ qty: 1 });
    const orderId = randomUUID();
    await consumer.handle(
      created_(orderId, [line(a)], new Date(Date.now() - 10 * 60_000)),
    );
    expect(await service.releaseExpired(5 * 60_000)).toBeGreaterThanOrEqual(1);
    expect(await row(a)).toMatchObject({
      status: 'published',
      quantity_available: 1,
    });
  });

  it('trả tiền sau khi đã nhả: còn hàng thì giữ lại', async () => {
    const a = await artwork({ qty: 1 });
    const orderId = randomUUID();
    const items = [line(a)];
    await consumer.handle(created_(orderId, items));
    await consumer.handle(
      env(CommerceEvents.OrderCancelled, {
        orderId,
        orderNumber: 'X',
        buyerId: buyer,
        reason: 'x',
        items,
      }),
    );
    await consumer.handle(
      env(CommerceEvents.OrderPaid, {
        orderId,
        orderNumber: 'X',
        buyerId: buyer,
        totalAmount: 1,
        paidAt: new Date().toISOString(),
        items,
        sellerIds: [seller],
      }),
    );
    expect(await reservations(orderId)).toEqual([
      { status: 'confirmed', quantity: 1 },
    ]);
    expect(await row(a)).toMatchObject({
      status: 'sold_out',
      quantity_available: 0,
    });
  });

  it('hoàn tiền đơn đã chốt => trả lại kho đúng các tác phẩm chưa gửi', async () => {
    const a = await artwork({ qty: 1 });
    const b = await artwork({ qty: 2 });
    const orderId = randomUUID();
    const items = [line(a), line(b)];
    await consumer.handle(created_(orderId, items));
    await consumer.handle(
      env(CommerceEvents.OrderPaid, {
        orderId,
        orderNumber: 'ART-T-R',
        buyerId: buyer,
        totalAmount: 2_000_000,
        paidAt: new Date().toISOString(),
        items,
        sellerIds: [seller],
      }),
    );
    expect(await row(a)).toEqual({ status: 'sold_out', quantity_available: 0 });
    const refunded = env(CommerceEvents.OrderRefunded, {
      orderId,
      orderNumber: 'ART-T-R',
      buyerId: buyer,
      amount: 1_000_000,
      restockItems: [line(a)],
    });
    await consumer.handle(refunded);
    await expect(consumer.handle(refunded)).resolves.toBe(false);
    expect(await row(a)).toEqual({
      status: 'published',
      quantity_available: 1,
    });
    // b đã gửi đi: không trả kho
    expect(await row(b)).toEqual({
      status: 'published',
      quantity_available: 1,
    });
    expect((await reservations(orderId)).map((r) => r.status).sort()).toEqual([
      'confirmed',
      'released',
    ]);
  });

  it('hóa đơn bán nhanh đã trả => trừ kho; tác phẩm của người khác bỏ qua', async () => {
    const a = await artwork({ qty: 2 });
    const other = await artwork({ owner: randomUUID() });
    await consumer.handle(
      env(CommerceEvents.InvoicePaid, {
        invoiceId: randomUUID(),
        invoiceNumber: 'INV-T-1',
        sellerId: seller,
        buyerId: buyer,
        totalAmount: 2_000_000,
        paidAt: new Date().toISOString(),
        items: [
          { artworkId: a, quantity: 2 },
          { artworkId: other, quantity: 1 },
        ],
      }),
    );
    expect(await row(a)).toEqual({ status: 'sold_out', quantity_available: 0 });
    expect(await row(other)).toEqual({
      status: 'published',
      quantity_available: 1,
    });
  });
});
