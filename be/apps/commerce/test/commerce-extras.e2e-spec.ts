/**
 * E2E phần hoàn thiện commerce (thanh toán giả lập): mã giảm giá, hoàn tiền, chi trả cho nghệ sĩ,
 * hóa đơn bán nhanh. Chạy trên commerce_db thật (đã migrate).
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
process.env.PAYOUT_HOLD_DAYS = '3';
process.env.PAYOUT_MIN_AMOUNT = '50000';

import { configureServiceApp, UserRole } from '@app/common';
import {
  CatalogEvents,
  CommerceEvents,
  EventEnvelope,
  InvoicePaidPayload,
  OrderRefundedPayload,
} from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CommerceModule } from '../src/commerce.module';
import { ReservationResultsConsumer } from '../src/orders/reservation-results.consumer';

type U = { id: string; role: UserRole };
interface OrderBody {
  id: string;
  status: string;
  stage: string;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  promotionCode: string | null;
  refund: { status: string; amount: number } | null;
  sellerOrders: {
    id: string;
    status: string;
    seller: { id: string };
    platformFeeAmount: number;
    sellerNetAmount: number;
  }[];
}
interface PromoBody {
  id: string;
  code: string;
  sellerId: string | null;
  usedCount: number;
  isActive: boolean;
}
interface SummaryBody {
  available: { amount: number; items: { id: string; source: string }[] };
  onHold: { amount: number; items: { id: string }[] };
  inProgressAmount: number;
  paidOutAmount: number;
}
interface PayoutBody {
  id: string;
  amount: number;
  status: string;
  items: { source: string; id: string; amount: number }[];
}
interface InvoiceBody {
  id: string;
  invoiceNumber: string;
  status: string;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  payUrl: string;
  payment: { mode: string; status: string; checkoutUrl: string | null } | null;
}

const address = {
  fullName: 'Người Mua',
  phone: '0912345678',
  line1: '1 Đinh Tiên Hoàng',
  province: 'Hà Nội',
};

describe('Commerce mở rộng (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let results: ReservationResultsConsumer;
  const buyer: U = { id: randomUUID(), role: UserRole.Collector };
  const buyer2: U = { id: randomUUID(), role: UserRole.Collector };
  const seller: U = { id: randomUUID(), role: UserRole.Seller };
  const seller2: U = { id: randomUUID(), role: UserRole.Seller };
  const seller3: U = { id: randomUUID(), role: UserRole.Seller };
  const admin: U = { id: randomUUID(), role: UserRole.Admin };
  const artworks: string[] = [];
  const codes: string[] = [];
  const t = (u: U) => ({
    Authorization: `Bearer ${jwt.sign({ sub: u.id, email: `${u.id}@t.vn`, role: u.role, ev: true })}`,
  });
  const http = () => request(app.getHttpServer());
  const uniq = (p: string) => {
    const c = `${p}${randomUUID().slice(0, 6)}`.toUpperCase();
    codes.push(c);
    return c;
  };

  const artwork = async (sellerId: string, price = 1_000_000, qty = 5) => {
    const id = randomUUID();
    artworks.push(id);
    await ds.query(
      `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, listing_type, status, price, quantity_available, updated_at)
       VALUES ($1, $2, 'Tranh thử', NULL, 'for_sale', 'published', $3, $4, now())`,
      [id, sellerId, price, qty],
    );
    return id;
  };
  const ok = (orderId: string): EventEnvelope => ({
    id: randomUUID(),
    type: CatalogEvents.ReservationSucceeded,
    source: 'catalog',
    occurredAt: new Date().toISOString(),
    payload: { orderId },
  });
  const order = async (
    u: U,
    items: { artworkId: string; quantity: number }[],
    promotionCode?: string,
  ) =>
    (
      await http()
        .post('/api/orders')
        .set(t(u))
        .send({ shippingAddress: address, items, promotionCode })
        .expect(201)
    ).body as OrderBody;
  const paidOrder = async (
    u: U,
    items: { artworkId: string; quantity: number }[],
    promotionCode?: string,
  ) => {
    const o = await order(u, items, promotionCode);
    await results.handle(ok(o.id));
    await http().post(`/api/payments/mock/${o.id}/pay`).set(t(u)).expect(204);
    return (await http().get(`/api/orders/${o.id}`).set(t(u)).expect(200))
      .body as OrderBody;
  };
  const outbox = (aggregateId: string, type: string) =>
    ds.query<{ payload: unknown }[]>(
      `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = $2`,
      [aggregateId, type],
    );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CommerceModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Commerce');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    results = app.get(ReservationResultsConsumer);
    await ds.query(
      `INSERT INTO seller_summaries (seller_id, display_name, slug, avatar_url, updated_at)
       VALUES ($1, 'Nghệ sĩ X', 'nghe-si-x', NULL, now()), ($2, 'Nghệ sĩ Y', 'nghe-si-y', NULL, now()),
              ($3, 'Nghệ sĩ Z', 'nghe-si-z', NULL, now())`,
      [seller.id, seller2.id, seller3.id],
    );
  });

  afterAll(async () => {
    const sellers = [seller.id, seller2.id, seller3.id];
    const users = [buyer.id, buyer2.id];
    const orderIds = (
      await ds.query<{ id: string }[]>(
        `SELECT id FROM orders WHERE buyer_id = ANY($1)`,
        [users],
      )
    ).map((r) => r.id);
    const invoiceIds = (
      await ds.query<{ id: string }[]>(
        `SELECT id FROM invoices WHERE seller_id = ANY($1)`,
        [sellers],
      )
    ).map((r) => r.id);
    const ids = [...orderIds, ...invoiceIds];
    await ds.query(`DELETE FROM payouts WHERE seller_id = ANY($1)`, [sellers]);
    await ds.query(
      `DELETE FROM seller_payout_accounts WHERE seller_id = ANY($1)`,
      [sellers],
    );
    await ds.query(
      `DELETE FROM refunds WHERE payment_id IN (SELECT id FROM payments WHERE order_id = ANY($1) OR invoice_id = ANY($1))`,
      [ids],
    );
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [ids]);
    await ds.query(
      `DELETE FROM payments WHERE order_id = ANY($1) OR invoice_id = ANY($1)`,
      [ids],
    );
    await ds.query(`DELETE FROM orders WHERE id = ANY($1)`, [orderIds]);
    await ds.query(`DELETE FROM invoices WHERE id = ANY($1)`, [invoiceIds]);
    await ds.query(`DELETE FROM promotions WHERE code = ANY($1)`, [codes]);
    await ds.query(`DELETE FROM carts WHERE user_id = ANY($1)`, [users]);
    await ds.query(`DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`, [
      artworks,
    ]);
    await ds.query(`DELETE FROM seller_summaries WHERE seller_id = ANY($1)`, [
      sellers,
    ]);
    await app.close();
  });

  describe('Mã giảm giá', () => {
    it('người mua không tạo được mã; nghệ sĩ tạo, mã trùng bị chặn', async () => {
      const code = uniq('GIAM');
      await http()
        .post('/api/promotions')
        .set(t(buyer))
        .send({ code, discountType: 'percent', discountValue: 10 })
        .expect(403);
      const p = (
        await http()
          .post('/api/promotions')
          .set(t(seller))
          .send({
            code: code.toLowerCase(),
            discountType: 'percent',
            discountValue: 10,
          })
          .expect(201)
      ).body as PromoBody;
      expect(p).toMatchObject({ code, sellerId: seller.id, isActive: true });
      await http()
        .post('/api/promotions')
        .set(t(seller2))
        .send({ code, discountType: 'fixed', discountValue: 1000 })
        .expect(409);
      await http()
        .post('/api/promotions')
        .set(t(seller))
        .send({ code: uniq('X'), discountType: 'percent', discountValue: 150 })
        .expect(400);
    });

    it('mã của nghệ sĩ: chỉ giảm phần của nghệ sĩ đó, nghệ sĩ chịu; hủy đơn trả lại lượt', async () => {
      const code = uniq('NS');
      await http()
        .post('/api/promotions')
        .set(t(seller))
        .send({
          code,
          discountType: 'percent',
          discountValue: 20,
          maxUsesPerUser: 1,
        })
        .expect(201);
      const a = await artwork(seller.id, 1_000_000);
      const b = await artwork(seller2.id, 500_000);
      const items = [
        { artworkId: a, quantity: 1 },
        { artworkId: b, quantity: 1 },
      ];
      const preview = (
        await http()
          .post('/api/promotions/preview')
          .set(t(buyer))
          .send({ code, items })
          .expect(200)
      ).body as {
        discountAmount: number;
        eligibleSubtotal: number;
        totalAmount: number;
      };
      expect(preview).toMatchObject({
        eligibleSubtotal: 1_000_000,
        discountAmount: 200_000,
        totalAmount: 1_300_000,
      });

      const o = await order(buyer, items, code.toLowerCase());
      expect(o).toMatchObject({
        subtotalAmount: 1_500_000,
        discountAmount: 200_000,
        totalAmount: 1_300_000,
        promotionCode: code,
      });
      const mine = o.sellerOrders.find((s) => s.seller.id === seller.id)!;
      const other = o.sellerOrders.find((s) => s.seller.id === seller2.id)!;
      // 1.000.000 - 200.000 = 800.000; phí 10% = 80.000
      expect(mine).toMatchObject({
        platformFeeAmount: 80_000,
        sellerNetAmount: 720_000,
      });
      expect(other).toMatchObject({
        platformFeeAmount: 50_000,
        sellerNetAmount: 450_000,
      });

      // Hết lượt của người này
      await http()
        .post('/api/orders')
        .set(t(buyer))
        .send({ shippingAddress: address, items, promotionCode: code })
        .expect(400);
      // Hủy đơn => dùng lại được
      await http()
        .post(`/api/orders/${o.id}/cancel`)
        .set(t(buyer))
        .send({})
        .expect(200);
      const list = (
        await http().get('/api/promotions').set(t(seller)).expect(200)
      ).body as { items: PromoBody[] };
      expect(list.items.find((p) => p.code === code)?.usedCount).toBe(0);
      await http()
        .post('/api/promotions/preview')
        .set(t(buyer))
        .send({ code, items })
        .expect(200);
    });

    it('mã sàn (admin): giảm cả đơn, sàn chịu; mã tắt / hết hạn / đơn tối thiểu', async () => {
      const code = uniq('SAN');
      const p = (
        await http()
          .post('/api/promotions')
          .set(t(admin))
          .send({
            code,
            discountType: 'fixed',
            discountValue: 100_000,
            minOrderAmount: 500_000,
          })
          .expect(201)
      ).body as PromoBody;
      expect(p.sellerId).toBeNull();
      const a = await artwork(seller.id, 400_000);
      const b = await artwork(seller2.id, 600_000);
      const o = await order(
        buyer2,
        [
          { artworkId: a, quantity: 1 },
          { artworkId: b, quantity: 1 },
        ],
        code,
      );
      expect(o.totalAmount).toBe(900_000);
      // Nghệ sĩ nhận đủ (giá - 10%), sàn chịu 100.000 chia theo tỷ lệ 40/60
      const sa = o.sellerOrders.find((s) => s.seller.id === seller.id)!;
      const sb = o.sellerOrders.find((s) => s.seller.id === seller2.id)!;
      expect(sa).toMatchObject({
        sellerNetAmount: 360_000,
        platformFeeAmount: 0,
      });
      expect(sb).toMatchObject({
        sellerNetAmount: 540_000,
        platformFeeAmount: 0,
      });

      const small = await artwork(seller.id, 300_000);
      const msg = async (c: string) =>
        (
          await http()
            .post('/api/promotions/preview')
            .set(t(buyer))
            .send({ code: c, items: [{ artworkId: small, quantity: 1 }] })
            .expect(400)
        ).body as { message: string };
      expect((await msg(code)).message).toContain('áp dụng cho đơn từ');
      expect((await msg('KHONGCO')).message).toContain('không tồn tại');
      await http()
        .patch(`/api/promotions/${p.id}`)
        .set(t(admin))
        .send({ isActive: false })
        .expect(200);
      expect((await msg(code)).message).toContain('đã tắt');
      // Nghệ sĩ không sửa được mã sàn
      await http()
        .patch(`/api/promotions/${p.id}`)
        .set(t(seller))
        .send({ isActive: true })
        .expect(404);
    });
  });

  describe('Hoàn tiền', () => {
    it('người mua yêu cầu → không gửi hàng được → admin hoàn → đơn refunded, trả kho', async () => {
      const a = await artwork(seller.id, 800_000);
      const o = await paidOrder(buyer, [{ artworkId: a, quantity: 1 }]);
      expect(o.status).toBe('paid');
      const account = {
        bankName: 'Vietcombank',
        accountNumber: '0123 456 789',
        accountName: 'nguyen van a',
      };
      await http()
        .post(`/api/orders/${o.id}/refund`)
        .set(t(buyer2))
        .send({ reason: 'Đổi ý không mua nữa', account })
        .expect(403);
      const after = (
        await http()
          .post(`/api/orders/${o.id}/refund`)
          .set(t(buyer))
          .send({ reason: 'Đổi ý không mua nữa', account })
          .expect(200)
      ).body as OrderBody;
      expect(after.refund).toMatchObject({
        status: 'pending',
        amount: 800_000,
      });
      await http()
        .post(`/api/orders/${o.id}/refund`)
        .set(t(buyer))
        .send({ reason: 'Gửi lại lần nữa', account })
        .expect(409);
      await http()
        .post(`/api/seller-orders/${o.sellerOrders[0].id}/ship`)
        .set(t(seller))
        .send({ carrier: 'GHN', trackingNumber: 'GHN1' })
        .expect(400);

      await http().get('/api/refunds').set(t(buyer)).expect(403);
      const list = (
        await http()
          .get('/api/refunds?status=pending')
          .set(t(admin))
          .expect(200)
      ).body as {
        items: {
          id: string;
          target: { id: string };
          refundAccount: { accountNumber: string; accountName: string };
        }[];
      };
      const r = list.items.find((x) => x.target.id === o.id)!;
      expect(r.refundAccount).toMatchObject({
        accountNumber: '0123456789',
        accountName: 'NGUYEN VAN A',
      });
      await http()
        .post(`/api/refunds/${r.id}/complete`)
        .set(t(admin))
        .send({ bankTransferRef: 'FT123456' })
        .expect(200);
      await http()
        .post(`/api/refunds/${r.id}/complete`)
        .set(t(admin))
        .send({ bankTransferRef: 'FT123456' })
        .expect(400);

      const done = (
        await http().get(`/api/orders/${o.id}`).set(t(buyer)).expect(200)
      ).body as OrderBody;
      expect(done.status).toBe('refunded');
      expect(done.refund?.status).toBe('completed');
      expect(done.sellerOrders[0].status).toBe('cancelled');
      const [ev] = await outbox(o.id, CommerceEvents.OrderRefunded);
      expect((ev.payload as OrderRefundedPayload).restockItems).toEqual([
        expect.objectContaining({ artworkId: a, quantity: 1 }),
      ]);
    });

    it('đã gửi hàng thì không tự yêu cầu được; admin từ chối yêu cầu', async () => {
      const a = await artwork(seller.id, 300_000);
      const o = await paidOrder(buyer, [{ artworkId: a, quantity: 1 }]);
      const body = {
        reason: 'Muốn hủy đơn',
        account: {
          bankName: 'ACB',
          accountNumber: '123456',
          accountName: 'A' + 'B',
        },
      };
      const o2 = await paidOrder(buyer, [{ artworkId: a, quantity: 1 }]);
      await http()
        .post(`/api/seller-orders/${o2.sellerOrders[0].id}/ship`)
        .set(t(seller))
        .send({ carrier: 'GHN', trackingNumber: 'GHN2' })
        .expect(200);
      await http()
        .post(`/api/orders/${o2.id}/refund`)
        .set(t(buyer))
        .send(body)
        .expect(400);

      await http()
        .post(`/api/orders/${o.id}/refund`)
        .set(t(buyer))
        .send(body)
        .expect(200);
      const list = (
        await http()
          .get('/api/refunds?status=pending')
          .set(t(admin))
          .expect(200)
      ).body as { items: { id: string; target: { id: string } }[] };
      const r = list.items.find((x) => x.target.id === o.id)!;
      await http()
        .post(`/api/refunds/${r.id}/reject`)
        .set(t(admin))
        .send({ reason: 'Tranh đã đóng gói xong' })
        .expect(200);
      const back = (
        await http().get(`/api/orders/${o.id}`).set(t(buyer)).expect(200)
      ).body as OrderBody;
      expect(back.status).toBe('paid');
      expect(back.refund?.status).toBe('rejected');
      // Bị từ chối thì nghệ sĩ gửi hàng tiếp được
      await http()
        .post(`/api/seller-orders/${o.sellerOrders[0].id}/ship`)
        .set(t(seller))
        .send({ carrier: 'GHN', trackingNumber: 'GHN3' })
        .expect(200);
    });
  });

  describe('Hóa đơn', () => {
    let inv: InvoiceBody;

    it('nghệ sĩ lập nháp, sửa, gửi; khách chưa xem được nháp', async () => {
      const a = await artwork(seller.id, 2_000_000, 2);
      const foreign = await artwork(seller2.id);
      const base = {
        customerName: 'Chị Hoa',
        customerEmail: 'Hoa@Example.com',
        items: [
          {
            artworkId: a,
            description: 'Tranh sơn dầu',
            unitPrice: 2_000_000,
            quantity: 1,
          },
          {
            description: 'Khung + vận chuyển',
            unitPrice: 300_000,
            quantity: 1,
          },
        ],
        discountAmount: 100_000,
      };
      await http().post('/api/invoices').set(t(buyer)).send(base).expect(403);
      await http()
        .post('/api/invoices')
        .set(t(seller))
        .send({
          ...base,
          items: [
            { artworkId: foreign, description: 'x', unitPrice: 1, quantity: 1 },
          ],
        })
        .expect(400);
      inv = (
        await http().post('/api/invoices').set(t(seller)).send(base).expect(201)
      ).body as InvoiceBody;
      expect(inv).toMatchObject({
        status: 'draft',
        subtotalAmount: 2_300_000,
        discountAmount: 100_000,
        totalAmount: 2_200_000,
      });
      expect(inv.invoiceNumber).toMatch(/^INV-\d{8}-\d{6}$/);
      expect(inv.payUrl).toContain(`/invoices/${inv.id}`);
      await http().get(`/api/invoices/${inv.id}/public`).expect(404);

      inv = (
        await http()
          .put(`/api/invoices/${inv.id}`)
          .set(t(seller))
          .send({ ...base, discountAmount: 200_000 })
          .expect(200)
      ).body as InvoiceBody;
      expect(inv.totalAmount).toBe(2_100_000);
      await http().get(`/api/invoices/${inv.id}`).set(t(seller2)).expect(403);
      inv = (
        await http()
          .post(`/api/invoices/${inv.id}/send`)
          .set(t(seller))
          .expect(200)
      ).body as InvoiceBody;
      expect(inv.status).toBe('sent');
      await http()
        .put(`/api/invoices/${inv.id}`)
        .set(t(seller))
        .send(base)
        .expect(400);
      const pub = (
        await http().get(`/api/invoices/${inv.id}/public`).expect(200)
      ).body as Record<string, unknown>;
      expect(pub).toMatchObject({ status: 'sent', totalAmount: 2_100_000 });
      expect(pub).not.toHaveProperty('customerEmail');
    });

    it('khách trả (giả lập) → hóa đơn đã trả, phát invoice.paid', async () => {
      await http().post(`/api/invoices/${inv.id}/pay`).expect(401);
      await http()
        .post(`/api/invoices/${inv.id}/pay`)
        .set(t(seller))
        .expect(403);
      const paying = (
        await http()
          .post(`/api/invoices/${inv.id}/pay`)
          .set(t(buyer))
          .expect(200)
      ).body as InvoiceBody;
      expect(paying.payment).toMatchObject({ mode: 'mock', status: 'pending' });
      expect(paying.payment?.checkoutUrl).toContain(
        `/payments/mock/invoice/${inv.id}`,
      );
      await http()
        .post(`/api/payments/mock/invoices/${inv.id}/pay`)
        .set(t(buyer2))
        .expect(403);
      await http()
        .post(`/api/payments/mock/invoices/${inv.id}/pay`)
        .set(t(buyer))
        .expect(204);
      const paid = (
        await http().get(`/api/invoices/${inv.id}`).set(t(seller)).expect(200)
      ).body as InvoiceBody;
      expect(paid.status).toBe('paid');
      await http()
        .post(`/api/invoices/${inv.id}/pay`)
        .set(t(buyer))
        .expect(400);
      await http()
        .post(`/api/invoices/${inv.id}/cancel`)
        .set(t(seller))
        .expect(400);
      const [ev] = await outbox(inv.id, CommerceEvents.InvoicePaid);
      expect(ev.payload as InvoicePaidPayload).toMatchObject({
        sellerId: seller.id,
        buyerId: buyer.id,
        totalAmount: 2_100_000,
        items: [{ quantity: 1 }],
      });
    });

    it('hủy hóa đơn đã gửi; danh sách đếm theo trạng thái', async () => {
      const draft = (
        await http()
          .post('/api/invoices')
          .set(t(seller))
          .send({
            customerName: 'Anh Nam',
            customerEmail: 'nam@example.com',
            items: [
              { description: 'Vẽ chân dung', unitPrice: 500_000, quantity: 1 },
            ],
          })
          .expect(201)
      ).body as InvoiceBody;
      await http()
        .post(`/api/invoices/${draft.id}/send`)
        .set(t(seller))
        .expect(200);
      const c = (
        await http()
          .post(`/api/invoices/${draft.id}/cancel`)
          .set(t(seller))
          .expect(200)
      ).body as InvoiceBody;
      expect(c.status).toBe('cancelled');
      await http()
        .post(`/api/invoices/${draft.id}/pay`)
        .set(t(buyer))
        .expect(400);
      const list = (
        await http().get('/api/invoices').set(t(seller)).expect(200)
      ).body as {
        counts: Record<string, number>;
        amounts: Record<string, number>;
      };
      expect(list.counts).toMatchObject({ paid: 1, cancelled: 1 });
      expect(list.amounts).toMatchObject({ paid: 2_100_000, sent: 0 });

      // Tìm theo tên / email khách (không phân biệt hoa thường), số hóa đơn; ký tự % được thoát.
      type ListBody = { items: { id: string }[]; total: number };
      const find = async (q: string) =>
        (
          await http()
            .get('/api/invoices')
            .query({ q })
            .set(t(seller))
            .expect(200)
        ).body as ListBody;
      expect((await find('chị hoa')).total).toBe(1);
      expect((await find('HOA@example')).total).toBe(1);
      expect((await find('anh')).total).toBe(1);
      expect((await find(inv.invoiceNumber)).items.map((i) => i.id)).toEqual([
        inv.id,
      ]);
      expect((await find('%')).total).toBe(0);
      expect((await find('không-có-ai')).total).toBe(0);
      expect(list.counts.paid).toBe(1);
    });
  });

  describe('Chi trả cho nghệ sĩ', () => {
    it('cần tài khoản; tiền chỉ rút được sau khi giao + đủ ngày chờ; admin chi', async () => {
      await http().post('/api/payouts').set(t(seller)).expect(400);
      await http()
        .put('/api/payouts/account')
        .set(t(seller))
        .send({
          bankBin: '97',
          bankName: 'VCB',
          accountNumber: '1',
          accountName: 'X',
        })
        .expect(400);
      await http()
        .put('/api/payouts/account')
        .set(t(seller))
        .send({
          bankBin: '970436',
          bankName: 'Vietcombank',
          accountNumber: '0011 0022 33',
          accountName: 'nghe si x',
        })
        .expect(200);

      let s = (
        await http().get('/api/payouts/summary').set(t(seller)).expect(200)
      ).body as SummaryBody;
      // Đơn đã gửi ở test hoàn tiền + hóa đơn vừa trả: đang chờ
      const heldBefore = s.onHold.items.length;
      expect(heldBefore).toBeGreaterThan(0);
      expect(s.available.amount).toBe(0);

      // Giao xong 1 đơn và lùi ngày giao, lùi ngày trả hóa đơn => rút được
      const a = await artwork(seller.id, 600_000);
      const o = await paidOrder(buyer2, [{ artworkId: a, quantity: 1 }]);
      const so = o.sellerOrders[0].id;
      await http()
        .post(`/api/seller-orders/${so}/ship`)
        .set(t(seller))
        .send({ carrier: 'GHN', trackingNumber: 'GHN9' })
        .expect(200);
      await http()
        .post(`/api/seller-orders/${so}/deliver`)
        .set(t(buyer2))
        .expect(200);
      s = (await http().get('/api/payouts/summary').set(t(seller)).expect(200))
        .body as SummaryBody;
      expect(s.available.items.find((i) => i.id === so)).toBeUndefined();
      await ds.query(
        `UPDATE seller_orders SET delivered_at = now() - interval '4 days' WHERE id = $1`,
        [so],
      );
      await ds.query(
        `UPDATE invoices SET paid_at = now() - interval '4 days' WHERE seller_id = $1 AND status = 'paid'`,
        [seller.id],
      );
      s = (await http().get('/api/payouts/summary').set(t(seller)).expect(200))
        .body as SummaryBody;
      // Đơn 600.000 - 10% = 540.000; hóa đơn 2.100.000 - 10% = 1.890.000
      expect(s.available.amount).toBe(540_000 + 1_890_000);
      expect(s.available.items.map((i) => i.source).sort()).toEqual([
        'invoice',
        'order',
      ]);

      const p = (await http().post('/api/payouts').set(t(seller)).expect(201))
        .body as PayoutBody;
      expect(p).toMatchObject({ amount: 2_430_000, status: 'pending' });
      expect(p.items).toHaveLength(2);
      await http().post('/api/payouts').set(t(seller)).expect(400);
      await http()
        .put('/api/payouts/account')
        .set(t(seller))
        .send({
          bankBin: '970436',
          bankName: 'Vietcombank',
          accountNumber: '999999',
          accountName: 'X Y',
        })
        .expect(400);
      s = (await http().get('/api/payouts/summary').set(t(seller)).expect(200))
        .body as SummaryBody;
      expect(s).toMatchObject({
        inProgressAmount: 2_430_000,
        available: { amount: 0 },
      });

      // Admin: lần đầu chuyển lỗi => các khoản quay lại; lần sau chi thành công
      await http().get('/api/payouts/admin').set(t(seller)).expect(403);
      await http()
        .post(`/api/payouts/${p.id}/failed`)
        .set(t(admin))
        .send({ reason: 'Sai tên chủ tài khoản' })
        .expect(200);
      s = (await http().get('/api/payouts/summary').set(t(seller)).expect(200))
        .body as SummaryBody;
      expect(s.available.amount).toBe(2_430_000);
      const p2 = (await http().post('/api/payouts').set(t(seller)).expect(201))
        .body as PayoutBody;
      await http()
        .post(`/api/payouts/${p2.id}/processing`)
        .set(t(admin))
        .expect(200);
      const paid = (
        await http()
          .post(`/api/payouts/${p2.id}/paid`)
          .set(t(admin))
          .send({ transferReference: 'FT999' })
          .expect(200)
      ).body as PayoutBody & { account: { isVerified: boolean } };
      expect(paid).toMatchObject({
        status: 'paid',
        account: { isVerified: true },
      });
      s = (await http().get('/api/payouts/summary').set(t(seller)).expect(200))
        .body as SummaryBody;
      expect(s).toMatchObject({
        paidOutAmount: 2_430_000,
        inProgressAmount: 0,
      });

      // Đã chi cho nghệ sĩ thì admin không hoàn tiền đơn qua hệ thống được
      await http()
        .post('/api/refunds')
        .set(t(admin))
        .send({ orderId: o.id, reason: 'Khiếu nại sau khi nhận' })
        .expect(409);
    });

    it('dưới mức tối thiểu thì chưa rút được', async () => {
      await http()
        .put('/api/payouts/account')
        .set(t(seller2))
        .send({
          bankBin: '970422',
          bankName: 'MB',
          accountNumber: '123456789',
          accountName: 'Y' + 'Y',
        })
        .expect(200);
      const a = await artwork(seller2.id, 40_000);
      const o = await paidOrder(buyer2, [{ artworkId: a, quantity: 1 }]);
      const so = o.sellerOrders[0].id;
      await http()
        .post(`/api/seller-orders/${so}/ship`)
        .set(t(seller2))
        .send({ carrier: 'GHN', trackingNumber: 'GHN10' })
        .expect(200);
      await http()
        .post(`/api/seller-orders/${so}/deliver`)
        .set(t(seller2))
        .expect(200);
      await ds.query(
        `UPDATE seller_orders SET delivered_at = now() - interval '10 days' WHERE id = $1`,
        [so],
      );
      const res = (
        await http().post('/api/payouts').set(t(seller2)).expect(400)
      ).body as {
        message: string;
      };
      expect(res.message).toContain('tối thiểu');
    });
  });

  describe('Thống kê quản trị', () => {
    it('chỉ admin; số liệu khớp dữ liệu, đủ ngày, có việc cần xử lý', async () => {
      await http().get('/api/admin/sales/stats').set(t(buyer)).expect(403);
      const st = (
        await http()
          .get('/api/admin/sales/stats?days=7')
          .set(t(admin))
          .expect(200)
      ).body as {
        gmv: number;
        paidOrders: number;
        averageOrderValue: number;
        platformFee: number;
        pending: { refunds: number; payouts: number };
        daily: { date: string; orders: number; gmv: number }[];
        topSellers: { sellerId: string; revenue: number }[];
      };
      const [db] = await ds.query<{ gmv: string; n: number }[]>(
        `SELECT COALESCE(SUM(total_amount), 0) AS gmv, count(*)::int AS n FROM orders
          WHERE status IN ('paid', 'completed')
            AND paid_at >= (((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 6)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`,
      );
      expect(st.gmv).toBe(Number(db.gmv));
      expect(st.paidOrders).toBe(db.n);
      expect(st.paidOrders).toBeGreaterThan(0);
      expect(st.averageOrderValue).toBe(Math.round(st.gmv / st.paidOrders));
      expect(st.platformFee).toBeGreaterThan(0);
      expect(st.daily).toHaveLength(7);
      expect(st.daily.reduce((n, d) => n + d.orders, 0)).toBe(st.paidOrders);
      expect(st.topSellers.length).toBeGreaterThan(0);
      const revenues = st.topSellers.map((x) => x.revenue);
      expect(revenues).toEqual([...revenues].sort((a, b) => b - a));
      await http()
        .get('/api/admin/sales/stats?days=1')
        .set(t(admin))
        .expect(400);
    });
  });

  describe('Thống kê bán hàng của nghệ sĩ', () => {
    it('Summary: doanh thu, giá trung bình / trung vị, 5 lần bán gần nhất; khối công khai', async () => {
      await http().get('/api/seller-stats/me').set(t(buyer)).expect(403);
      const empty = (
        await http().get(`/api/seller-stats/${seller3.id}`).expect(200)
      ).body as Record<string, unknown>;
      expect(empty).toEqual({
        salesCount: 0,
        averagePrice: null,
        medianPrice: null,
        lastSales: [],
      });

      const a1 = await artwork(seller3.id, 1_000_000);
      const a2 = await artwork(seller3.id, 3_000_000);
      const a3 = await artwork(seller3.id, 2_000_000);
      const a4 = await artwork(seller3.id, 5_000_000);
      await paidOrder(buyer, [{ artworkId: a1, quantity: 1 }]);
      await paidOrder(buyer2, [
        { artworkId: a2, quantity: 1 },
        { artworkId: a3, quantity: 1 },
      ]);
      // Đơn chưa trả không được tính.
      await order(buyer, [{ artworkId: a1, quantity: 1 }]);

      const inv = (
        await http()
          .post('/api/invoices')
          .set(t(seller3))
          .send({
            customerName: 'Anh Tùng',
            customerEmail: 'tung@example.com',
            items: [
              {
                artworkId: a4,
                description: 'Tranh lụa',
                unitPrice: 5_000_000,
                quantity: 1,
              },
              { description: 'Vận chuyển', unitPrice: 300_000, quantity: 1 },
            ],
          })
          .expect(201)
      ).body as InvoiceBody;
      await http()
        .post(`/api/invoices/${inv.id}/send`)
        .set(t(seller3))
        .expect(200);
      await http()
        .post(`/api/invoices/${inv.id}/pay`)
        .set(t(buyer))
        .expect(200);
      await http()
        .post(`/api/payments/mock/invoices/${inv.id}/pay`)
        .set(t(buyer))
        .expect(204);

      const st = (
        await http()
          .get('/api/seller-stats/me?days=7')
          .set(t(seller3))
          .expect(200)
      ).body as {
        days: number;
        revenue: number;
        orders: number;
        invoicesPaid: number;
        itemsSold: number;
        buyers: number;
        toShip: number;
        salesCount: number;
        averagePrice: number;
        medianPrice: number;
        lastSales: { artworkId: string; price: number }[];
        daily: { date: string; revenue: number; sales: number }[];
        topArtworks: { artworkId: string | null; revenue: number }[];
      };
      expect(st).toMatchObject({
        days: 7,
        revenue: 11_300_000,
        orders: 2,
        invoicesPaid: 1,
        itemsSold: 5,
        buyers: 2,
        toShip: 2,
        salesCount: 4,
        averagePrice: 2_750_000,
        medianPrice: 2_500_000,
      });
      expect(st.daily).toHaveLength(7);
      expect(st.daily.reduce((n, d) => n + d.revenue, 0)).toBe(11_300_000);
      expect(st.daily.reduce((n, d) => n + d.sales, 0)).toBe(5);
      // Cũ → mới: hóa đơn trả sau cùng nên đứng cuối.
      expect(st.lastSales).toHaveLength(4);
      expect(st.lastSales.at(-1)).toMatchObject({
        artworkId: a4,
        price: 5_000_000,
      });
      expect(st.topArtworks[0]).toMatchObject({
        artworkId: a4,
        revenue: 5_000_000,
      });

      const pub = (
        await http().get(`/api/seller-stats/${seller3.id}`).expect(200)
      ).body as Record<string, unknown>;
      expect(pub).toMatchObject({
        salesCount: 4,
        averagePrice: 2_750_000,
        medianPrice: 2_500_000,
      });
      expect(pub).not.toHaveProperty('revenue');
      await http()
        .get('/api/seller-stats/me?days=3')
        .set(t(seller3))
        .expect(400);
    });
  });

  describe('Tách bạch vai trò', () => {
    it('nghệ sĩ / quản trị không mua được: giỏ hàng, đặt hàng, xem giảm giá, trả hóa đơn đều 403', async () => {
      const admin: U = { id: randomUUID(), role: UserRole.Admin };
      for (const u of [seller, admin]) {
        const res = await http().get('/api/cart').set(t(u)).expect(403);
        expect((res.body as { message: string }).message).toContain(
          'Chỉ tài khoản nhà sưu tầm',
        );
        await http()
          .post('/api/orders')
          .set(t(u))
          .send({ items: [{ artworkId: randomUUID(), quantity: 1 }] })
          .expect(403);
        await http()
          .post('/api/promotions/preview')
          .set(t(u))
          .send({ code: 'X' })
          .expect(403);
        await http()
          .post(`/api/invoices/${randomUUID()}/pay`)
          .set(t(u))
          .expect(403);
      }
      // Nhà sưu tầm vẫn dùng bình thường.
      await http().get('/api/cart').set(t(buyer)).expect(200);
    });
  });
});
