/**
 * E2E Commerce với PayOS (khóa giả, fetch tới PayOS bị thay bằng mock):
 * tạo link có chữ ký đúng, webhook kiểm chữ ký / chống trùng / sai số tiền, hỏi lại trạng thái.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.PAYOS_CLIENT_ID = 'test-client';
process.env.PAYOS_API_KEY = 'test-api-key';
process.env.PAYOS_CHECKSUM_KEY = 'test-checksum-key';
process.env.PAYOS_BASE_URL = 'https://payos.test';
process.env.WEB_ORIGIN = 'https://artium.test';
process.env.PAYMENT_PROVIDER = 'payos';

import { configureServiceApp, UserRole } from '@app/common';
import { CatalogEvents, CommerceEvents } from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CommerceModule } from '../src/commerce.module';
import { ReservationResultsConsumer } from '../src/orders/reservation-results.consumer';
import { signObject, signPaymentRequest } from '../src/payments/payos.client';

const KEY = 'test-checksum-key';
const address = {
  fullName: 'Người Mua',
  phone: '0912345678',
  line1: '1 Hàng Bạc',
  province: 'Hà Nội',
};

interface OrderBody {
  id: string;
  status: string;
  stage: string;
  cancelReason: string | null;
  payment: {
    mode: string;
    status: string;
    checkoutUrl: string | null;
    qrCode: string | null;
    orderCode: number;
    amount: number;
  } | null;
}

type PayOsHandler = (
  url: string,
  init?: RequestInit,
) => { code: string; desc: string; data: Record<string, unknown> | null };

describe('Commerce + PayOS (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let results: ReservationResultsConsumer;
  let payos: PayOsHandler;
  const calls: { url: string; body: Record<string, unknown> | null }[] = [];
  const buyer = randomUUID();
  const seller = randomUUID();
  const artworks: string[] = [];
  const auth = () => ({
    Authorization: `Bearer ${jwt.sign({ sub: buyer, email: 'b@t.vn', role: UserRole.Collector, ev: true })}`,
  });
  const http = () => request(app.getHttpServer());

  const realFetch = global.fetch;
  const fakeFetch = (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (!url.startsWith('https://payos.test')) return realFetch(input, init);
    calls.push({
      url,
      body: init?.body
        ? (JSON.parse(init.body as string) as Record<string, unknown>)
        : null,
    });
    const res = payos(url, init);
    const body = res.data
      ? { ...res, signature: signObject(res.data, KEY) }
      : res;
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  };
  const linkOk: PayOsHandler = () => ({
    code: '00',
    desc: 'success',
    data: {
      paymentLinkId: `pl_${randomUUID().slice(0, 8)}`,
      checkoutUrl: 'https://pay.payos.vn/web/abc',
      qrCode: '000201...',
      status: 'PENDING',
    },
  });

  const newOrder = async () => {
    const id = randomUUID();
    artworks.push(id);
    await ds.query(
      `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, listing_type, status, price, quantity_available, updated_at)
       VALUES ($1, $2, 'Tranh PayOS', NULL, 'for_sale', 'published', 2000000, 1, now())`,
      [id, seller],
    );
    const o = (
      await http()
        .post('/api/orders')
        .set(auth())
        .send({
          shippingAddress: address,
          items: [{ artworkId: id, quantity: 1 }],
        })
        .expect(201)
    ).body as OrderBody;
    await results.handle({
      id: randomUUID(),
      type: CatalogEvents.ReservationSucceeded,
      source: 'catalog',
      occurredAt: new Date().toISOString(),
      payload: { orderId: o.id },
    });
    return (await http().get(`/api/orders/${o.id}`).set(auth()).expect(200))
      .body as OrderBody;
  };
  const webhook = (
    orderCode: number,
    amount: number,
    code = '00',
    reference = 'FT123',
  ) => {
    const data = {
      orderCode,
      amount,
      description: 'ART',
      accountNumber: '123',
      reference,
      transactionDateTime: '2026-12-07 15:30:00',
      currency: 'VND',
      paymentLinkId: 'pl',
      code,
      desc: code === '00' ? 'success' : 'fail',
      counterAccountBankId: null,
      counterAccountBankName: null,
      counterAccountName: null,
      counterAccountNumber: null,
      virtualAccountName: null,
      virtualAccountNumber: null,
    };
    return {
      code: '00',
      desc: 'success',
      success: true,
      data,
      signature: signObject(data, KEY),
    };
  };
  const status = async (id: string) =>
    (await http().get(`/api/orders/${id}`).set(auth()).expect(200))
      .body as OrderBody;

  beforeAll(async () => {
    global.fetch = fakeFetch;
    payos = linkOk;
    const moduleRef = await Test.createTestingModule({
      imports: [CommerceModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Commerce');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    results = app.get(ReservationResultsConsumer);
  });

  afterAll(async () => {
    global.fetch = realFetch;
    const ids = (
      await ds.query<{ id: string }[]>(
        `SELECT id FROM orders WHERE buyer_id = $1`,
        [buyer],
      )
    ).map((r) => r.id);
    const codes = (
      await ds.query<{ c: string }[]>(
        `SELECT order_code::text AS c FROM payments WHERE order_id = ANY($1)`,
        [ids],
      )
    ).map((r) => r.c);
    await ds.query(
      `DELETE FROM payment_webhook_events WHERE order_code::text = ANY($1)`,
      [codes],
    );
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM payments WHERE order_id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM orders WHERE id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`, [
      artworks,
    ]);
    await app.close();
  });

  beforeEach(() => {
    payos = linkOk;
    calls.length = 0;
  });

  it('chế độ payos; tạo link với chữ ký đúng và URL quay về web', async () => {
    expect((await http().get('/api/payments/config').expect(200)).body).toEqual(
      { mode: 'payos' },
    );
    const o = await newOrder();
    expect(o.stage).toBe('awaiting_payment');
    expect(o.payment).toMatchObject({
      mode: 'payos',
      checkoutUrl: 'https://pay.payos.vn/web/abc',
      qrCode: '000201...',
      amount: 2_000_000,
    });
    const req = calls.find((c) =>
      c.url.endsWith('/v2/payment-requests'),
    )!.body!;
    expect(req).toMatchObject({
      orderCode: o.payment!.orderCode,
      amount: 2_000_000,
      returnUrl: `https://artium.test/orders/${o.id}?payment=return`,
      cancelUrl: `https://artium.test/orders/${o.id}?payment=cancel`,
    });
    expect((req.description as string).length).toBeLessThanOrEqual(25);
    expect(req.signature).toBe(signPaymentRequest(req as never, KEY));
  });

  it('webhook hợp lệ => đã thanh toán; gửi lại y hệt => bỏ qua', async () => {
    const o = await newOrder();
    const body = webhook(o.payment!.orderCode, 2_000_000);
    expect(
      (await http().post('/api/webhooks/payos').send(body).expect(200)).body,
    ).toEqual({ success: true, status: 'processed' });
    expect(
      (await http().post('/api/webhooks/payos').send(body).expect(200)).body,
    ).toEqual({ success: true, status: 'ignored' });
    const cur = await status(o.id);
    expect(cur).toMatchObject({ status: 'paid', payment: { status: 'paid' } });
    const [p] = await ds.query<{ transaction_reference: string }[]>(
      `SELECT transaction_reference FROM payments WHERE order_id = $1`,
      [o.id],
    );
    expect(p.transaction_reference).toBe('FT123');
    const events = await ds.query<{ event_type: string }[]>(
      `SELECT event_type FROM outbox WHERE aggregate_id = $1`,
      [o.id],
    );
    expect(
      events.filter((e) => e.event_type === CommerceEvents.OrderPaid),
    ).toHaveLength(1);
  });

  it('sai chữ ký / thiếu dữ liệu => 400, không ghi nhận', async () => {
    const o = await newOrder();
    const body = webhook(o.payment!.orderCode, 2_000_000);
    await http()
      .post('/api/webhooks/payos')
      .send({ ...body, signature: 'x'.repeat(64) })
      .expect(400);
    await http()
      .post('/api/webhooks/payos')
      .send({ ...body, data: { ...body.data, amount: 1 } })
      .expect(400);
    await http().post('/api/webhooks/payos').send({}).expect(400);
    expect((await status(o.id)).status).toBe('pending_payment');
  });

  it('thiếu tiền => failed; mã lỗi => ignored; orderCode lạ (PayOS gửi thử) => ignored', async () => {
    const o = await newOrder();
    expect(
      (
        await http()
          .post('/api/webhooks/payos')
          .send(webhook(o.payment!.orderCode, 1_000))
          .expect(200)
      ).body,
    ).toMatchObject({ status: 'failed' });
    expect(
      (
        await http()
          .post('/api/webhooks/payos')
          .send(webhook(o.payment!.orderCode, 2_000_000, '01', 'R2'))
          .expect(200)
      ).body,
    ).toMatchObject({ status: 'ignored' });
    expect(
      (
        await http()
          .post('/api/webhooks/payos')
          .send(webhook(123, 10_000))
          .expect(200)
      ).body,
    ).toMatchObject({ status: 'ignored' });
    expect((await status(o.id)).status).toBe('pending_payment');
  });

  it('tiền về sau khi đơn đã hủy => ghi failed để hoàn tiền, đơn vẫn hủy', async () => {
    const o = await newOrder();
    await http().post(`/api/orders/${o.id}/cancel`).set(auth()).expect(200);
    expect(
      calls.some((c) =>
        c.url.endsWith(`/v2/payment-requests/${o.payment!.orderCode}/cancel`),
      ),
    ).toBe(true);
    const res = await http()
      .post('/api/webhooks/payos')
      .send(webhook(o.payment!.orderCode, 2_000_000, '00', 'LATE'))
      .expect(200);
    expect(res.body).toMatchObject({ status: 'failed' });
    expect((await status(o.id)).status).toBe('cancelled');
  });

  it('PayOS từ chối tạo link => hủy đơn kèm lý do', async () => {
    payos = () => ({
      code: '20',
      desc: 'Thông tin truyền lên không đúng',
      data: null,
    });
    const o = await newOrder();
    expect(o).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Không tạo được link thanh toán, vui lòng đặt lại',
      payment: { status: 'failed' },
    });
  });

  it('quay về từ PayOS: hỏi lại trạng thái — PAID => đã thanh toán; CANCELLED => hủy đơn', async () => {
    const paid = await newOrder();
    payos = () => ({
      code: '00',
      desc: 'success',
      data: {
        status: 'PAID',
        amount: 2_000_000,
        amountPaid: 2_000_000,
        transactions: [
          {
            reference: 'REF9',
            transactionDateTime: '2026-12-07 16:00:00',
            amount: 2_000_000,
          },
        ],
      },
    });
    expect(
      (
        (
          await http()
            .post(`/api/orders/${paid.id}/payment/refresh`)
            .set(auth())
            .expect(200)
        ).body as OrderBody
      ).status,
    ).toBe('paid');

    payos = linkOk;
    const cancelled = await newOrder();
    payos = () => ({
      code: '00',
      desc: 'success',
      data: {
        status: 'CANCELLED',
        amount: 2_000_000,
        amountPaid: 0,
        transactions: [],
      },
    });
    const res = (
      await http()
        .post(`/api/orders/${cancelled.id}/payment/refresh`)
        .set(auth())
        .expect(200)
    ).body as OrderBody;
    expect(res).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Người mua hủy thanh toán',
    });
  });

  it('thanh toán giả lập bị tắt khi đã có khóa PayOS', async () => {
    const o = await newOrder();
    await http().post(`/api/payments/mock/${o.id}/pay`).set(auth()).expect(404);
  });
});
