import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const TZ = 'Asia/Ho_Chi_Minh';

/** Kỳ thống kê = `days` ngày gần nhất theo giờ Việt Nam, tính cả hôm nay (khớp với `daily`). */
export interface SalesStats {
  days: number;
  /** Tổng giá trị đơn đã thanh toán trong kỳ (không tính đơn đã hoàn tiền). */
  gmv: number;
  paidOrders: number;
  averageOrderValue: number;
  /** Phí sàn thu được từ các đơn trong kỳ. */
  platformFee: number;
  /** Tiền đã hoàn cho người mua trong kỳ. */
  refunded: number;
  buyers: number;
  /** Việc cần xử lý ngay (không phụ thuộc kỳ). */
  pending: {
    refunds: number;
    refundAmount: number;
    payouts: number;
    payoutAmount: number;
    awaitingPayment: number;
    /** Đơn bán đã thanh toán nhưng nghệ sĩ chưa gửi hàng > 3 ngày. */
    lateShipments: number;
  };
  daily: { date: string; orders: number; gmv: number }[];
  topSellers: {
    sellerId: string;
    displayName: string | null;
    slug: string | null;
    orders: number;
    revenue: number;
  }[];
}

/** Số liệu bán hàng cho trang Tổng quan quản trị (commerce). */
@Injectable()
export class AdminSalesService {
  constructor(private readonly ds: DataSource) {}

  async stats(days = 30): Promise<SalesStats> {
    const [s] = await this.ds.query<
      {
        gmv: string;
        paid_orders: number;
        buyers: number;
        platform_fee: string;
        refunded: string;
      }[]
    >(
      `WITH period AS (
         SELECT * FROM orders
          WHERE paid_at >= (((now() AT TIME ZONE $2)::date - ($1::int - 1))::timestamp AT TIME ZONE $2)
            AND status IN ('paid', 'completed', 'refunded'))
       SELECT
         COALESCE(SUM(total_amount) FILTER (WHERE status <> 'refunded'), 0) AS gmv,
         count(*) FILTER (WHERE status <> 'refunded')::int AS paid_orders,
         count(DISTINCT buyer_id)::int AS buyers,
         (SELECT COALESCE(SUM(so.platform_fee_amount), 0) FROM seller_orders so
            JOIN period o ON o.id = so.order_id
           WHERE so.status <> 'cancelled' AND o.status <> 'refunded') AS platform_fee,
         (SELECT COALESCE(SUM(amount), 0) FROM refunds
           WHERE status = 'completed' AND processed_at >= (((now() AT TIME ZONE $2)::date - ($1::int - 1))::timestamp AT TIME ZONE $2)) AS refunded
       FROM period`,
      [days, TZ],
    );
    const [p] = await this.ds.query<
      {
        refunds: number;
        refund_amount: string;
        payouts: number;
        payout_amount: string;
        awaiting: number;
        late: number;
      }[]
    >(
      `SELECT
         (SELECT count(*)::int FROM refunds WHERE status = 'pending') AS refunds,
         (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE status = 'pending') AS refund_amount,
         (SELECT count(*)::int FROM payouts WHERE status IN ('pending', 'processing')) AS payouts,
         (SELECT COALESCE(SUM(amount), 0) FROM payouts WHERE status IN ('pending', 'processing')) AS payout_amount,
         (SELECT count(*)::int FROM orders WHERE status = 'pending_payment' AND payment_expires_at > now()) AS awaiting,
         (SELECT count(*)::int FROM seller_orders so JOIN orders o ON o.id = so.order_id
           WHERE o.status = 'paid' AND so.status IN ('pending', 'confirmed')
             AND o.paid_at < now() - interval '3 days') AS late`,
    );
    const daily = await this.ds.query<
      { date: string; orders: number; gmv: string }[]
    >(
      `SELECT to_char(g.d, 'YYYY-MM-DD') AS date,
              count(o.id)::int AS orders,
              COALESCE(SUM(o.total_amount), 0) AS gmv
         FROM generate_series(
                (now() AT TIME ZONE $2)::date - ($1::int - 1),
                (now() AT TIME ZONE $2)::date,
                interval '1 day') AS g(d)
         LEFT JOIN orders o
           ON o.status IN ('paid', 'completed')
          AND (o.paid_at AT TIME ZONE $2)::date = g.d
        GROUP BY g.d
        ORDER BY g.d`,
      [days, TZ],
    );
    const top = await this.ds.query<
      {
        seller_id: string;
        display_name: string | null;
        slug: string | null;
        orders: number;
        revenue: string;
      }[]
    >(
      `SELECT so.seller_id, ss.display_name, ss.slug,
              count(*)::int AS orders,
              SUM(so.subtotal_amount) AS revenue
         FROM seller_orders so
         JOIN orders o ON o.id = so.order_id
         LEFT JOIN seller_summaries ss ON ss.seller_id = so.seller_id
        WHERE o.status IN ('paid', 'completed') AND so.status <> 'cancelled'
          AND o.paid_at >= (((now() AT TIME ZONE $2)::date - ($1::int - 1))::timestamp AT TIME ZONE $2)
        GROUP BY so.seller_id, ss.display_name, ss.slug
        ORDER BY revenue DESC, orders DESC
        LIMIT 5`,
      [days, TZ],
    );
    const gmv = Number(s.gmv);
    return {
      days,
      gmv,
      paidOrders: s.paid_orders,
      averageOrderValue: s.paid_orders ? Math.round(gmv / s.paid_orders) : 0,
      platformFee: Number(s.platform_fee),
      refunded: Number(s.refunded),
      buyers: s.buyers,
      pending: {
        refunds: p.refunds,
        refundAmount: Number(p.refund_amount),
        payouts: p.payouts,
        payoutAmount: Number(p.payout_amount),
        awaitingPayment: p.awaiting,
        lateShipments: p.late,
      },
      daily: daily.map((d) => ({
        date: d.date,
        orders: d.orders,
        gmv: Number(d.gmv),
      })),
      topSellers: top.map((t) => ({
        sellerId: t.seller_id,
        displayName: t.display_name,
        slug: t.slug,
        orders: t.orders,
        revenue: Number(t.revenue),
      })),
    };
  }
}
