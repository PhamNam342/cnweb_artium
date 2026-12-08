/**
 * E2E Commerce với VNPay (khóa sandbox giả): URL thanh toán có chữ ký đúng, IPN / return kiểm chữ ký,
 * chống xử lý trùng, sai số tiền, người mua hủy (hủy đơn), thanh toán lỗi (tạo lần thanh toán mới).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.PAYMENT_PROVIDER = 'vnpay';
process.env.VNPAY_TMN_CODE = 'ARTTEST1';
process.env.VNPAY_HASH_SECRET = 'TESTHASHSECRETTESTHASHSECRET1234';
process.env.VNPAY_PAYMENT_URL =
  'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
process.env.WEB_ORIGIN = 'https://artium.test';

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
import { vnpaySign } from '../src/payments/vnpay.client';

const TMN = 'ARTTEST1';
const SECRET = 'TESTHASHSECRETTESTHASHSECRET1234';
const PRICE = 2000000;
const address = {
  fullName: 'Người Mua',
  phone: '0912345678',
  line1: '1 Hàng Bạc',
  province: 'Hà Nội',
};

interface OrderBody {
  id: string;
  stage: string;
  cancelReason: string | null;
  payment: {
    mode: string;
    status: string;
    checkoutUrl: string | null;
    orderCode: number;
    amount: number;
  } | null;
}

interface IpnBody {
  RspCode: string;
  Message: string;
}

interface ReturnBody {
  orderId: string;
  success: boolean;
  message: string;
}

describe('Commerce + VNPay (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let results: ReservationResultsConsumer;
  const buyer = randomUUID();
  const stranger = randomUUID();
  const seller = randomUUID();
  const artworks: string[] = [];
  const token = (sub: string) => ({
    Authorization: `Bearer ${jwt.sign({ sub, email: 'b@t.vn', role: UserRole.Collector, ev: true })}`,
  });
  const auth = () => token(buyer);
  const http = () => request(app.getHttpServer());

  /** Tham số VNPay gửi về (đã ký bằng khóa thật của merchant). */
  const vnp = (
    orderCode: number,
    amount: number,
    responseCode = '00',
    transactionNo = '14600001',
  ): Record<string, string> => {
    const params: Record<string, string> = {
      vnp_Amount: String(amount * 100),
      vnp_BankCode: 'NCB',
      vnp_BankTranNo: 'VNP14600001',
      vnp_CardType: 'ATM',
      vnp_OrderInfo: 'Thanh toan don hang ART-20261207-000001',
      vnp_PayDate: '20261207163512',
      vnp_ResponseCode: responseCode,
      vnp_TmnCode: TMN,
      vnp_TransactionNo: responseCode === '00' ? transactionNo : '0',
      vnp_TransactionStatus: responseCode === '00' ? '00' : '02',
      vnp_TxnRef: String(orderCode),
    };
    return { ...params, vnp_SecureHash: vnpaySign(params, SECRET) };
  };
  const ipn = async (params: Record<string, string>) =>
    (await http().get('/api/webhooks/vnpay').query(params).expect(200))
      .body as IpnBody;
  const back = (params: Record<string, string>, as = buyer) =>
    http().post('/api/payments/vnpay/return').set(token(as)).send({ params });
  const status = async (id: string) =>
    (await http().get(`/api/orders/${id}`).set(auth()).expect(200))
      .body as OrderBody;

  const newOrder = async () => {
    const id = randomUUID();
    artworks.push(id);
    await ds.query(
      `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, listing_type, status, price, quantity_available, updated_at)
       VALUES ($1, $2, 'Tranh VNPay', NULL, 'for_sale', 'published', $3, 1, now())`,
      [id, seller, PRICE],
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
    return status(o.id);
  };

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
  });

  afterAll(async () => {
    const ids = (
      await ds.query<{ id: string }[]>(
        `SELECT id FROM orders WHERE buyer_id = $1
         UNION ALL SELECT id FROM invoices WHERE seller_id = $2`,
        [buyer, seller],
      )
    ).map((r) => r.id);
    const codes = (
      await ds.query<{ c: string }[]>(
        `SELECT order_code::text AS c FROM payments WHERE order_id = ANY($1) OR invoice_id = ANY($1)`,
        [ids],
      )
    ).map((r) => r.c);
    await ds.query(
      `DELETE FROM payment_webhook_events WHERE order_code::text = ANY($1)`,
      [codes],
    );
    await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [ids]);
    await ds.query(
      `DELETE FROM payments WHERE order_id = ANY($1) OR invoice_id = ANY($1)`,
      [ids],
    );
    await ds.query(`DELETE FROM orders WHERE id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM invoices WHERE id = ANY($1)`, [ids]);
    await ds.query(`DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`, [
      artworks,
    ]);
    await app.close();
  });

  it('cấu hình: chế độ vnpay', async () => {
    await http()
      .get('/api/payments/config')
      .expect(200)
      .expect({ mode: 'vnpay' });
  });

  it('giữ hàng xong => URL thanh toán VNPay có chữ ký đúng', async () => {
    const o = await newOrder();
    expect(o.stage).toBe('awaiting_payment');
    expect(o.payment).toMatchObject({
      mode: 'vnpay',
      status: 'pending',
      amount: PRICE,
    });
    const url = new URL(o.payment!.checkoutUrl!);
    expect(url.origin + url.pathname).toBe(
      'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
    );
    const q = Object.fromEntries(url.searchParams);
    expect(q).toMatchObject({
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: TMN,
      vnp_Amount: String(PRICE * 100),
      vnp_CurrCode: 'VND',
      vnp_TxnRef: String(o.payment!.orderCode),
      vnp_ReturnUrl: 'https://artium.test/payments/vnpay/return',
      vnp_Locale: 'vn',
    });
    expect(q.vnp_CreateDate).toMatch(/^\d{14}$/);
    expect(q.vnp_ExpireDate).toMatch(/^\d{14}$/);
    expect(Number(q.vnp_ExpireDate)).toBeGreaterThan(Number(q.vnp_CreateDate));
    expect(q.vnp_OrderInfo).toMatch(/^Thanh toan don hang ART-\d{8}-\d{6}$/);
    const { vnp_SecureHash: hash, ...signed } = q;
    expect(hash).toBe(vnpaySign(signed, SECRET));
  });

  it('IPN thành công => đơn đã thanh toán; gửi lại => 02', async () => {
    const o = await newOrder();
    const params = vnp(o.payment!.orderCode, PRICE, '00', '14600077');
    expect(await ipn(params)).toEqual({
      RspCode: '00',
      Message: 'Confirm Success',
    });
    const paid = await status(o.id);
    expect(paid.stage).toBe('paid');
    expect(paid.payment!.status).toBe('paid');
    const [row] = await ds.query<{ transaction_reference: string }[]>(
      `SELECT transaction_reference FROM payments WHERE order_id = $1`,
      [o.id],
    );
    expect(row.transaction_reference).toBe('14600077');
    const events = await ds.query<{ event_type: string }[]>(
      `SELECT event_type FROM outbox WHERE aggregate_id = $1 AND event_type = $2`,
      [o.id, CommerceEvents.OrderPaid],
    );
    expect(events).toHaveLength(1);

    expect((await ipn(params)).RspCode).toBe('02');
    // Người mua quay về sau khi IPN đã xử lý: vẫn báo thành công.
    const r = (await back(params).expect(200)).body as ReturnBody;
    expect(r).toMatchObject({ orderId: o.id, success: true });
  });

  it('IPN sai chữ ký => 97, sai số tiền => 04, không có giao dịch => 01', async () => {
    const o = await newOrder();
    const code = o.payment!.orderCode;
    const forged: Record<string, string> = { ...vnp(code, PRICE) };
    forged.vnp_Amount = String(PRICE * 100 - 100);
    expect((await ipn(forged)).RspCode).toBe('97');
    expect((await ipn({ vnp_TxnRef: String(code) })).RspCode).toBe('97');
    expect((await ipn(vnp(code, PRICE - 1000))).RspCode).toBe('04');
    expect((await ipn(vnp(9_999_999_999, PRICE))).RspCode).toBe('01');
    expect((await status(o.id)).stage).toBe('awaiting_payment');
  });

  it('return: người mua hủy trên VNPay => hủy đơn, nhả hàng', async () => {
    const o = await newOrder();
    const r = (await back(vnp(o.payment!.orderCode, PRICE, '24')).expect(200))
      .body as ReturnBody;
    expect(r).toEqual({
      orderId: o.id,
      invoiceId: null,
      success: false,
      message: 'Người mua hủy thanh toán',
    });
    const cur = await status(o.id);
    expect(cur.stage).toBe('cancelled');
    expect(cur.cancelReason).toBe('Người mua hủy thanh toán');
    expect(cur.payment!.status).toBe('cancelled');
    const events = await ds.query<{ event_type: string }[]>(
      `SELECT event_type FROM outbox WHERE aggregate_id = $1 AND event_type = $2`,
      [o.id, CommerceEvents.OrderCancelled],
    );
    expect(events).toHaveLength(1);
  });

  it('return: thanh toán lỗi (thiếu số dư) => tạo lần thanh toán mới, trả lại được', async () => {
    const o = await newOrder();
    const first = o.payment!.orderCode;
    const r = (await back(vnp(first, PRICE, '51')).expect(200))
      .body as ReturnBody;
    expect(r.success).toBe(false);
    expect(r.message).toContain('không đủ số dư');

    const cur = await status(o.id);
    expect(cur.stage).toBe('awaiting_payment');
    expect(cur.payment!.status).toBe('pending');
    expect(cur.payment!.orderCode).not.toBe(first);
    const url = new URL(cur.payment!.checkoutUrl!);
    expect(url.searchParams.get('vnp_TxnRef')).toBe(
      String(cur.payment!.orderCode),
    );
    const rows = await ds.query<{ status: string }[]>(
      `SELECT status FROM payments WHERE order_id = $1 ORDER BY created_at`,
      [o.id],
    );
    expect(rows.map((x) => x.status)).toEqual(['failed', 'pending']);

    // IPN của lần lỗi đến muộn: đã xử lý.
    expect((await ipn(vnp(first, PRICE, '51'))).RspCode).toBe('02');
    // Lần mới thành công.
    expect((await ipn(vnp(cur.payment!.orderCode, PRICE))).RspCode).toBe('00');
    expect((await status(o.id)).stage).toBe('paid');
  });

  it('return: chữ ký sai => 400; đơn người khác => 403', async () => {
    const o = await newOrder();
    const params = vnp(o.payment!.orderCode, PRICE);
    await back({ ...params, vnp_ResponseCode: '24' }).expect(400);
    await back(params, stranger).expect(403);
    expect((await status(o.id)).stage).toBe('awaiting_payment');
  });

  it('hóa đơn: link VNPay, lỗi thì trả lại được, IPN thành công => hóa đơn đã trả', async () => {
    const sellerAuth = {
      Authorization: `Bearer ${jwt.sign({ sub: seller, email: 's@t.vn', role: UserRole.Seller, ev: true })}`,
    };
    const inv = (
      await http()
        .post('/api/invoices')
        .set(sellerAuth)
        .send({
          customerName: 'Khách VNPay',
          customerEmail: 'k@t.vn',
          items: [{ description: 'Commission', unitPrice: PRICE, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };
    await http()
      .post(`/api/invoices/${inv.id}/send`)
      .set(sellerAuth)
      .expect(200);
    type Pub = {
      status: string;
      payment: { orderCode: number; checkoutUrl: string; status: string };
    };
    let pub = (
      await http().post(`/api/invoices/${inv.id}/pay`).set(auth()).expect(200)
    ).body as Pub;
    const url = new URL(pub.payment.checkoutUrl);
    expect(url.searchParams.get('vnp_Amount')).toBe(String(PRICE * 100));
    expect(url.searchParams.get('vnp_ReturnUrl')).toBe(
      'https://artium.test/payments/vnpay/return',
    );

    const fail = (
      await back(vnp(pub.payment.orderCode, PRICE, '51')).expect(200)
    ).body as ReturnBody & { invoiceId: string };
    expect(fail).toMatchObject({
      orderId: null,
      invoiceId: inv.id,
      success: false,
    });
    pub = (
      await http().post(`/api/invoices/${inv.id}/pay`).set(auth()).expect(200)
    ).body as Pub;
    expect(pub.payment.status).toBe('pending');
    await back(vnp(pub.payment.orderCode, PRICE), stranger).expect(403);
    expect((await ipn(vnp(pub.payment.orderCode, PRICE))).RspCode).toBe('00');
    expect((await ipn(vnp(pub.payment.orderCode, PRICE))).RspCode).toBe('02');
    const done = (
      await http().get(`/api/invoices/${inv.id}/public`).expect(200)
    ).body as Pub;
    expect(done.status).toBe('paid');
  });
});
