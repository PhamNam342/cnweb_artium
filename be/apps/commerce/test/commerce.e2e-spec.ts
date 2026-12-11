/**
 * E2E Commerce (chế độ thanh toán giả lập — PAYMENT_PROVIDER=mock):
 * giỏ hàng → đặt hàng → (catalog giữ hàng, gọi thẳng consumer) → thanh toán giả lập → giao hàng.
 * Chạy trên commerce_db thật (COMMERCE_DATABASE_URL, đã migrate).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.PAYOS_CLIENT_ID = '';
process.env.PAYOS_API_KEY = '';
process.env.PAYOS_CHECKSUM_KEY = '';
process.env.PAYMENT_MOCK_ENABLED = 'true';
process.env.PAYMENT_PROVIDER = 'mock';
process.env.PLATFORM_FEE_PERCENT = '10';
process.env.ORDER_PAYMENT_TTL_MINUTES = '15';

import { configureServiceApp, UserRole } from '@app/common';
import {
  CatalogEvents,
  CommerceEvents,
  EventEnvelope,
  OrderCreatedPayload,
} from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CommerceModule } from '../src/commerce.module';
import { OrdersService } from '../src/orders/orders.service';
import { ReservationResultsConsumer } from '../src/orders/reservation-results.consumer';

interface CartBody {
  groups: {
    seller: { id: string; displayName: string };
    items: { artworkId: string; quantity: number; problem: string | null }[];
    subtotal: number;
  }[];
  itemCount: number;
  subtotal: number;
  hasProblems: boolean;
}
interface OrderBody {
  id: string;
  orderNumber: string;
  status: string;
  stage: string;
  totalAmount: number;
  cancelReason: string | null;
  payment: { mode: string; status: string; checkoutUrl: string | null } | null;
  sellerOrders: {
    id: string;
    status: string;
    seller: { id: string };
    subtotalAmount: number;
    platformFeeAmount: number;
    sellerNetAmount: number;
    items: { artworkId: string }[];
  }[];
}

const address = {
  fullName: 'Người Mua',
  phone: '0912 345 678',
  line1: '1 Đinh Tiên Hoàng',
  district: 'Hoàn Kiếm',
  province: 'Hà Nội',
};

describe('Commerce (e2e, thanh toán giả lập)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let orders: OrdersService;
  let results: ReservationResultsConsumer;
  const buyer = { id: randomUUID(), role: UserRole.Collector };
  const other = { id: randomUUID(), role: UserRole.Collector };
  const sellerA = { id: randomUUID(), role: UserRole.Seller };
  const sellerB = { id: randomUUID(), role: UserRole.Seller };
  const artworks: string[] = [];
  const t = (u: { id: string; role: UserRole }) => ({
    Authorization: `Bearer ${jwt.sign({ sub: u.id, email: `${u.id}@t.vn`, role: u.role, ev: true })}`,
  });
  const http = () => request(app.getHttpServer());

  const artwork = async (
    seller: string,
    opts: {
      price?: number | null;
      qty?: number;
      status?: string;
      listing?: string;
      title?: string;
    } = {},
  ) => {
    const id = randomUUID();
    artworks.push(id);
    await ds.query(
      `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, listing_type, status, price, quantity_available, updated_at)
       VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, now())`,
      [
        id,
        seller,
        opts.title ?? 'Tranh thử',
        opts.listing ?? 'for_sale',
        opts.status ?? 'published',
        opts.price === undefined ? 1_000_000 : opts.price,
        opts.qty ?? 1,
      ],
    );
    return id;
  };
  const outboxOf = (orderId: string) =>
    ds.query<{ event_type: string; payload: OrderCreatedPayload }[]>(
      `SELECT event_type, payload FROM outbox WHERE aggregate_id = $1 ORDER BY created_at`,
      [orderId],
    );
  const reserved = (
    orderId: string,
    ok = true,
    failedArtwork?: string,
  ): EventEnvelope => ({
    id: randomUUID(),
    type: ok
      ? CatalogEvents.ReservationSucceeded
      : CatalogEvents.ReservationFailed,
    source: 'catalog',
    occurredAt: new Date().toISOString(),
    payload: ok
      ? { orderId }
      : {
          orderId,
          problems: [
            { artworkId: failedArtwork, reason: 'Tác phẩm đã hết hàng' },
          ],
        },
  });
  const order = async (
    u = buyer,
    body: object = { shippingAddress: address },
  ) =>
    (await http().post('/api/orders').set(t(u)).send(body).expect(201))
      .body as OrderBody;
  const get = async (id: string, u = buyer) =>
    (await http().get(`/api/orders/${id}`).set(t(u)).expect(200))
      .body as OrderBody;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CommerceModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Commerce');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    orders = app.get(OrdersService);
    results = app.get(ReservationResultsConsumer);
    await ds.query(
      `INSERT INTO seller_summaries (seller_id, display_name, slug, avatar_url, updated_at)
       VALUES ($1, 'Nghệ sĩ A', 'nghe-si-a', NULL, now()), ($2, 'Nghệ sĩ B', 'nghe-si-b', NULL, now())`,
      [sellerA.id, sellerB.id],
    );
  });

  afterAll(async () => {
    const users = [buyer.id, other.id];
    const ids = (
      await ds.query<{ id: string }[]>(
        `SELECT id FROM orders WHERE buyer_id = ANY($1)`,
        [users],
      )
    ).map((r) => r.id);
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM payments WHERE order_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM orders WHERE id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM carts WHERE user_id = ANY($1)`, [users]);
    await ds.query(`DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`, [
      artworks,
    ]);
    await ds.query(`DELETE FROM seller_summaries WHERE seller_id = ANY($1)`, [
      [sellerA.id, sellerB.id],
    ]);
    await app.close();
  });

  afterEach(async () => {
    await ds.query(
      `DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE user_id = $1)`,
      [buyer.id],
    );
  });

  it('chưa đăng nhập → 401; cấu hình thanh toán là mock', async () => {
    await http().get('/api/cart').expect(401);
    await http().post('/api/orders').send({}).expect(401);
    expect((await http().get('/api/payments/config').expect(200)).body).toEqual(
      { mode: 'mock' },
    );
  });

  describe('Giỏ hàng', () => {
    it('thêm, nhóm theo nghệ sĩ, sửa số lượng, xóa', async () => {
      const a1 = await artwork(sellerA.id, { qty: 3 });
      const b1 = await artwork(sellerB.id, { price: 2_500_000 });
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: a1 })
        .expect(201);
      let cart = (
        await http()
          .post('/api/cart/items')
          .set(t(buyer))
          .send({ artworkId: b1 })
          .expect(201)
      ).body as CartBody;
      expect(cart.groups.map((g) => g.seller.displayName)).toEqual([
        'Nghệ sĩ A',
        'Nghệ sĩ B',
      ]);
      expect(cart.subtotal).toBe(3_500_000);
      cart = (
        await http()
          .patch(`/api/cart/items/${a1}`)
          .set(t(buyer))
          .send({ quantity: 3 })
          .expect(200)
      ).body as CartBody;
      expect(cart.itemCount).toBe(4);
      expect(cart.subtotal).toBe(5_500_000);
      await http()
        .patch(`/api/cart/items/${a1}`)
        .set(t(buyer))
        .send({ quantity: 4 })
        .expect(400);
      cart = (
        await http().delete(`/api/cart/items/${b1}`).set(t(buyer)).expect(200)
      ).body as CartBody;
      expect(cart.groups).toHaveLength(1);
      await http().delete(`/api/cart/items/${b1}`).set(t(buyer)).expect(404);
    });

    it('không thêm được: tác phẩm của mình, nháp, chỉ trưng bày, không có giá, hết hàng, vượt số lượng', async () => {
      const own = await artwork(sellerA.id);
      await http()
        .post('/api/cart/items')
        .set(t(sellerA))
        .send({ artworkId: own })
        .expect(403); // nghệ sĩ không mua được (tách bạch vai trò)
      for (const opts of [
        { status: 'draft' },
        { listing: 'display_only' },
        { price: null, listing: 'inquire' },
        { status: 'sold_out', qty: 0 },
      ]) {
        const id = await artwork(sellerA.id, opts);
        await http()
          .post('/api/cart/items')
          .set(t(buyer))
          .send({ artworkId: id })
          .expect(400);
      }
      const one = await artwork(sellerA.id, { qty: 1 });
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: one })
        .expect(201);
      const res = await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: one })
        .expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Giỏ hàng đã có 1 bản, chỉ còn 1 bản',
      );
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: randomUUID() })
        .expect(400);
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: 'x' })
        .expect(400);
    });

    it('tác phẩm hết hàng sau khi đã vào giỏ => dòng đó báo lỗi, không tính tiền', async () => {
      const a = await artwork(sellerA.id);
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: a })
        .expect(201);
      await ds.query(
        `UPDATE artwork_summaries SET status = 'sold_out', quantity_available = 0 WHERE artwork_id = $1`,
        [a],
      );
      const cart = (await http().get('/api/cart').set(t(buyer)).expect(200))
        .body as CartBody;
      expect(cart.hasProblems).toBe(true);
      expect(cart.groups[0].items[0].problem).toBe('Tác phẩm đã hết hàng');
      expect(cart.subtotal).toBe(0);
    });
  });

  describe('Đặt hàng và thanh toán giả lập', () => {
    it('giỏ trống → 400; thiếu / sai địa chỉ → 400', async () => {
      await http()
        .post('/api/orders')
        .set(t(buyer))
        .send({ shippingAddress: address })
        .expect(400);
      await http().post('/api/orders').set(t(buyer)).send({}).expect(400);
      const a = await artwork(sellerA.id);
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: a })
        .expect(201);
      await http()
        .post('/api/orders')
        .set(t(buyer))
        .send({ shippingAddress: { ...address, phone: '123' } })
        .expect(400);
    });

    it('có món không mua được → 409 kèm danh sách', async () => {
      const a = await artwork(sellerA.id, { title: 'Hoa sen' });
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: a })
        .expect(201);
      await ds.query(
        `UPDATE artwork_summaries SET status = 'archived' WHERE artwork_id = $1`,
        [a],
      );
      const res = await http()
        .post('/api/orders')
        .set(t(buyer))
        .send({ shippingAddress: address })
        .expect(409);
      expect(res.body).toMatchObject({
        message: 'Hoa sen: Tác phẩm không còn mở bán',
        problems: [
          {
            artworkId: a,
            title: 'Hoa sen',
            reason: 'Tác phẩm không còn mở bán',
          },
        ],
      });
    });

    it('trọn luồng: đặt từ giỏ (2 nghệ sĩ) → giữ hàng → thanh toán → giao → hoàn tất', async () => {
      const a = await artwork(sellerA.id, { price: 1_000_000, qty: 2 });
      const b = await artwork(sellerB.id, { price: 3_000_000 });
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: a, quantity: 2 })
        .expect(201);
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: b })
        .expect(201);

      const o = await order(buyer, {
        shippingAddress: address,
        buyerNote: '  Gói kỹ giúp mình  ',
      });
      expect(o).toMatchObject({
        status: 'pending_payment',
        stage: 'reserving',
        totalAmount: 5_000_000,
        payment: null,
      });
      expect(o.orderNumber).toMatch(/^ART-\d{8}-\d{6}$/);
      const subA = o.sellerOrders.find((s) => s.seller.id === sellerA.id)!;
      expect(subA).toMatchObject({
        subtotalAmount: 2_000_000,
        platformFeeAmount: 200_000,
        sellerNetAmount: 1_800_000,
      });
      expect(
        ((await http().get('/api/cart').set(t(buyer))).body as CartBody)
          .itemCount,
      ).toBe(0);

      const [created] = await outboxOf(o.id);
      expect(created.event_type).toBe(CommerceEvents.OrderCreated);
      expect(created.payload.items).toEqual(
        expect.arrayContaining([
          {
            artworkId: a,
            sellerId: sellerA.id,
            quantity: 2,
            unitPrice: 1_000_000,
          },
          {
            artworkId: b,
            sellerId: sellerB.id,
            quantity: 1,
            unitPrice: 3_000_000,
          },
        ]),
      );

      // Người bán chưa thấy đơn chưa thanh toán
      expect(
        (
          (await http().get('/api/seller-orders').set(t(sellerA)).expect(200))
            .body as { total: number }
        ).total,
      ).toBe(0);

      const ok = reserved(o.id);
      await results.handle(ok);
      await results.handle(ok); // trùng
      let cur = await get(o.id);
      expect(cur.stage).toBe('awaiting_payment');
      expect(cur.payment).toMatchObject({ mode: 'mock', status: 'pending' });
      expect(cur.payment!.checkoutUrl).toBe(
        `http://localhost:5173/payments/mock/${o.id}`,
      );
      expect(
        (
          await ds.query<unknown[]>(
            `SELECT 1 FROM payments WHERE order_id = $1`,
            [o.id],
          )
        ).length,
      ).toBe(1);

      await http()
        .post(`/api/payments/mock/${o.id}/pay`)
        .set(t(other))
        .expect(403);
      await http()
        .post(`/api/payments/mock/${o.id}/pay`)
        .set(t(buyer))
        .expect(204);
      await http()
        .post(`/api/payments/mock/${o.id}/pay`)
        .set(t(buyer))
        .expect(400);
      cur = await get(o.id);
      expect(cur).toMatchObject({
        status: 'paid',
        stage: 'paid',
        payment: { status: 'paid' },
      });
      expect(cur.sellerOrders.every((s) => s.status === 'confirmed')).toBe(
        true,
      );
      expect((await outboxOf(o.id)).map((e) => e.event_type)).toContain(
        CommerceEvents.OrderPaid,
      );
      await http().post(`/api/orders/${o.id}/cancel`).set(t(buyer)).expect(400);

      // Nghệ sĩ A gửi hàng
      const list = (
        await http().get('/api/seller-orders').set(t(sellerA)).expect(200)
      ).body as {
        items: {
          id: string;
          shippingAddress: { phone: string };
          buyerNote: string;
        }[];
        counts: Record<string, number>;
      };
      expect(list.counts).toEqual({ confirmed: 1, shipped: 0, delivered: 0 });
      expect(list.items[0]).toMatchObject({
        shippingAddress: { phone: '0912345678' },
        buyerNote: 'Gói kỹ giúp mình',
      });
      const soA = list.items[0].id;
      const soB = cur.sellerOrders.find((s) => s.seller.id === sellerB.id)!.id;
      await http()
        .post(`/api/seller-orders/${soA}/ship`)
        .set(t(sellerB))
        .send({ carrier: 'GHN', trackingNumber: 'GHN123' })
        .expect(404);
      await http()
        .post(`/api/seller-orders/${soA}/ship`)
        .set(t(sellerA))
        .send({ carrier: '', trackingNumber: '1' })
        .expect(400);
      await http()
        .post(`/api/seller-orders/${soA}/deliver`)
        .set(t(buyer))
        .expect(400); // chưa gửi
      await http()
        .post(`/api/seller-orders/${soA}/ship`)
        .set(t(sellerA))
        .send({ carrier: 'GHN', trackingNumber: 'GHN123' })
        .expect(200);
      await http()
        .post(`/api/seller-orders/${soA}/ship`)
        .set(t(sellerA))
        .send({ carrier: 'GHN', trackingNumber: 'GHN123' })
        .expect(400);
      await http().get('/api/seller-orders').set(t(buyer)).expect(403);

      // Người mua nhận phần A; còn phần B => chưa hoàn tất
      await http()
        .post(`/api/seller-orders/${soA}/deliver`)
        .set(t(other))
        .expect(403);
      await http()
        .post(`/api/seller-orders/${soA}/deliver`)
        .set(t(buyer))
        .expect(200);
      expect((await get(o.id)).status).toBe('paid');
      await http()
        .post(`/api/seller-orders/${soB}/ship`)
        .set(t(sellerB))
        .send({ carrier: 'Viettel Post', trackingNumber: 'VTP999' })
        .expect(200);
      const done = (
        await http()
          .post(`/api/seller-orders/${soB}/deliver`)
          .set(t(sellerB))
          .expect(200)
      ).body as { orderStatus: string };
      expect(done.orderStatus).toBe('completed');
      expect((await get(o.id)).stage).toBe('completed');
    });

    it('"Mua ngay" (items) không đụng tới giỏ', async () => {
      const inCart = await artwork(sellerA.id);
      const now = await artwork(sellerB.id);
      await http()
        .post('/api/cart/items')
        .set(t(buyer))
        .send({ artworkId: inCart })
        .expect(201);
      const o = await order(buyer, {
        shippingAddress: address,
        items: [{ artworkId: now, quantity: 1 }],
      });
      expect(o.sellerOrders).toHaveLength(1);
      expect(
        ((await http().get('/api/cart').set(t(buyer))).body as CartBody)
          .itemCount,
      ).toBe(1);
    });

    it('catalog không giữ được hàng => đơn bị hủy kèm lý do', async () => {
      const a = await artwork(sellerA.id, { title: 'Phố cổ' });
      const o = await order(buyer, {
        shippingAddress: address,
        items: [{ artworkId: a, quantity: 1 }],
      });
      await results.handle(reserved(o.id, false, a));
      const cur = await get(o.id);
      expect(cur).toMatchObject({
        status: 'cancelled',
        stage: 'cancelled',
        cancelReason: 'Phố cổ: Tác phẩm đã hết hàng',
      });
      expect((await outboxOf(o.id)).map((e) => e.event_type)).toContain(
        CommerceEvents.OrderCancelled,
      );
    });

    it('người mua hủy đơn chờ thanh toán; người khác không xem / hủy được', async () => {
      const a = await artwork(sellerA.id);
      const o = await order(buyer, {
        shippingAddress: address,
        items: [{ artworkId: a, quantity: 1 }],
      });
      await results.handle(reserved(o.id));
      await http().get(`/api/orders/${o.id}`).set(t(other)).expect(403);
      await http().post(`/api/orders/${o.id}/cancel`).set(t(other)).expect(403);
      const res = (
        await http()
          .post(`/api/orders/${o.id}/cancel`)
          .set(t(buyer))
          .expect(200)
      ).body as OrderBody;
      expect(res).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Người mua hủy đơn',
        payment: { status: 'cancelled' },
      });
      await http()
        .post(`/api/payments/mock/${o.id}/pay`)
        .set(t(buyer))
        .expect(400);
    });

    it('quá hạn thanh toán => job hủy đơn, payment expired', async () => {
      const a = await artwork(sellerA.id);
      const o = await order(buyer, {
        shippingAddress: address,
        items: [{ artworkId: a, quantity: 1 }],
      });
      await results.handle(reserved(o.id));
      await ds.query(
        `UPDATE orders SET payment_expires_at = now() - interval '1 minute' WHERE id = $1`,
        [o.id],
      );
      await ds.query(
        `UPDATE payments SET expires_at = now() - interval '1 minute' WHERE order_id = $1`,
        [o.id],
      );
      await http()
        .post(`/api/payments/mock/${o.id}/pay`)
        .set(t(buyer))
        .expect(400);
      expect(await orders.expireDue()).toBeGreaterThanOrEqual(1);
      const cur = await get(o.id);
      expect(cur).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Hết hạn thanh toán',
        payment: { status: 'expired' },
      });
    });

    it('danh sách đơn mua của tôi, lọc theo trạng thái', async () => {
      const all = (await http().get('/api/orders').set(t(buyer)).expect(200))
        .body as { total: number; items: OrderBody[] };
      expect(all.total).toBeGreaterThanOrEqual(4);
      const cancelled = (
        await http()
          .get('/api/orders?status=cancelled')
          .set(t(buyer))
          .expect(200)
      ).body as { items: OrderBody[] };
      expect(cancelled.items.length).toBeGreaterThan(0);
      expect(cancelled.items.every((o) => o.status === 'cancelled')).toBe(true);
      expect(
        (
          (await http().get('/api/orders').set(t(other)).expect(200)).body as {
            total: number;
          }
        ).total,
      ).toBe(0);
    });
  });
});
