import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const TZ = 'Asia/Ho_Chi_Minh';
/** Đầu kỳ: 0h ngày (hôm nay - days + 1) giờ Việt Nam. $1 = days, $2 = TZ. */
const PERIOD_START = `(((now() AT TIME ZONE $2)::date - ($1::int - 1))::timestamp AT TIME ZONE $2)`;

/**
 * Các lần bán tác phẩm của một nghệ sĩ (một dòng / tác phẩm): đơn giỏ hàng đã thanh toán
 * (không tính đơn đã hoàn / phần đơn bị hủy) + hóa đơn bán nhanh đã trả. $X = sellerId.
 */
const SALES_SQL = (seller: string) => `
  SELECT oi.artwork_id, oi.artwork_title AS title, oi.unit_price AS price, oi.quantity,
         oi.line_total AS amount, o.paid_at AS sold_at, 'order' AS source
    FROM order_items oi
    JOIN seller_orders so ON so.id = oi.seller_order_id
    JOIN orders o ON o.id = so.order_id
   WHERE so.seller_id = ${seller} AND so.status <> 'cancelled'
     AND o.status IN ('paid', 'completed') AND o.paid_at IS NOT NULL
  UNION ALL
  SELECT ii.artwork_id, ii.description AS title, ii.unit_price AS price, ii.quantity,
         ii.line_total AS amount, i.paid_at AS sold_at, 'invoice' AS source
    FROM invoice_items ii
    JOIN invoices i ON i.id = ii.invoice_id
   WHERE i.seller_id = ${seller} AND i.status = 'paid' AND i.paid_at IS NOT NULL`;

export interface SaleView {
  artworkId: string | null;
  title: string;
  price: number;
  soldAt: string;
}

/** Figma "Sales Statistics" (hiện công khai trên trang nghệ sĩ). */
export interface PublicSalesStats {
  salesCount: number;
  averagePrice: number | null;
  medianPrice: number | null;
  /** 5 lần bán tác phẩm gần nhất (cũ → mới). */
  lastSales: SaleView[];
}

export interface SellerSalesStats extends PublicSalesStats {
  days: number;
  /** Doanh thu (giá bán, chưa trừ phí sàn) trong kỳ. */
  revenue: number;
  /** Doanh thu thực nhận từ đơn giỏ hàng trong kỳ (đã trừ phí sàn). */
  orderNet: number;
  orders: number;
  invoicesPaid: number;
  itemsSold: number;
  buyers: number;
  /** Đơn đã thanh toán đang chờ nghệ sĩ gửi hàng. */
  toShip: number;
  daily: { date: string; revenue: number; sales: number }[];
  topArtworks: {
    artworkId: string | null;
    title: string;
    sold: number;
    revenue: number;
  }[];
}

/** Số liệu bán hàng cho trang Summary của nghệ sĩ + khối "Sales Statistics" công khai. */
@Injectable()
export class SellerStatsService {
  constructor(private readonly ds: DataSource) {}

  async publicStats(sellerId: string): Promise<PublicSalesStats> {
    const [agg] = await this.ds.query<
      { n: number; avg: string | null; median: string | null }[]
    >(
      `SELECT count(*)::int AS n,
              round(avg(price)) AS avg,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY price)) AS median
         FROM (${SALES_SQL('$1')}) s
        WHERE s.artwork_id IS NOT NULL`,
      [sellerId],
    );
    const last = await this.ds.query<
      {
        artwork_id: string | null;
        title: string;
        price: string;
        sold_at: Date;
      }[]
    >(
      `SELECT * FROM (
         SELECT artwork_id, title, price, sold_at FROM (${SALES_SQL('$1')}) s
          WHERE s.artwork_id IS NOT NULL
          ORDER BY sold_at DESC LIMIT 5) x
        ORDER BY sold_at ASC`,
      [sellerId],
    );
    return {
      salesCount: agg.n,
      averagePrice: agg.avg === null ? null : Number(agg.avg),
      medianPrice: agg.median === null ? null : Number(agg.median),
      lastSales: last.map((r) => ({
        artworkId: r.artwork_id,
        title: r.title,
        price: Number(r.price),
        soldAt: new Date(r.sold_at).toISOString(),
      })),
    };
  }

  async sellerStats(sellerId: string, days = 30): Promise<SellerSalesStats> {
    const sales = SALES_SQL('$3');
    const [p] = await this.ds.query<
      { revenue: string; items: number; invoices: number }[]
    >(
      `SELECT COALESCE(SUM(amount), 0) AS revenue,
              COALESCE(SUM(quantity), 0)::int AS items,
              (SELECT count(*)::int FROM invoices
                WHERE seller_id = $3 AND status = 'paid' AND paid_at >= ${PERIOD_START}) AS invoices
         FROM (${sales}) s
        WHERE s.sold_at >= ${PERIOD_START}`,
      [days, TZ, sellerId],
    );
    const [o] = await this.ds.query<
      { orders: number; net: string; buyers: number; to_ship: number }[]
    >(
      `SELECT count(*) FILTER (WHERE o.paid_at >= ${PERIOD_START})::int AS orders,
              COALESCE(SUM(so.seller_net_amount) FILTER (WHERE o.paid_at >= ${PERIOD_START}), 0) AS net,
              count(DISTINCT o.buyer_id) FILTER (WHERE o.paid_at >= ${PERIOD_START})::int AS buyers,
              count(*) FILTER (WHERE o.status = 'paid' AND so.status IN ('pending', 'confirmed'))::int AS to_ship
         FROM seller_orders so JOIN orders o ON o.id = so.order_id
        WHERE so.seller_id = $3 AND so.status <> 'cancelled'
          AND o.status IN ('paid', 'completed')`,
      [days, TZ, sellerId],
    );
    const daily = await this.ds.query<
      { date: string; revenue: string; sales: number }[]
    >(
      `SELECT to_char(g.d, 'YYYY-MM-DD') AS date,
              COALESCE(SUM(s.amount), 0) AS revenue,
              COALESCE(SUM(s.quantity), 0)::int AS sales
         FROM generate_series(
                (now() AT TIME ZONE $2)::date - ($1::int - 1),
                (now() AT TIME ZONE $2)::date,
                interval '1 day') AS g(d)
         LEFT JOIN (${sales}) s ON (s.sold_at AT TIME ZONE $2)::date = g.d
        GROUP BY g.d ORDER BY g.d`,
      [days, TZ, sellerId],
    );
    const top = await this.ds.query<
      {
        artwork_id: string | null;
        title: string;
        sold: number;
        revenue: string;
      }[]
    >(
      `SELECT artwork_id, max(title) AS title, SUM(quantity)::int AS sold, SUM(amount) AS revenue
         FROM (${sales}) s
        WHERE s.sold_at >= ${PERIOD_START}
        GROUP BY artwork_id, CASE WHEN artwork_id IS NULL THEN title END
        ORDER BY revenue DESC LIMIT 5`,
      [days, TZ, sellerId],
    );
    return {
      ...(await this.publicStats(sellerId)),
      days,
      revenue: Number(p.revenue),
      orderNet: Number(o.net),
      orders: o.orders,
      invoicesPaid: p.invoices,
      itemsSold: p.items,
      buyers: o.buyers,
      toShip: o.to_ship,
      daily: daily.map((d) => ({
        date: d.date,
        revenue: Number(d.revenue),
        sales: d.sales,
      })),
      topArtworks: top.map((t) => ({
        artworkId: t.artwork_id,
        title: t.title,
        sold: t.sold,
        revenue: Number(t.revenue),
      })),
    };
  }
}
