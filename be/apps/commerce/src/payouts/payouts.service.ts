import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, In } from 'typeorm';
import { SellerRef } from '../cart/cart.service';
import { formatVnd } from '../common/money';
import { OrderMapper } from '../orders/order.mapper';
import {
  MarkPayoutFailedDto,
  MarkPayoutPaidDto,
  PayoutListQueryDto,
  SavePayoutAccountDto,
} from './dto/payout.dto';
import {
  Payout,
  PayoutItem,
  PayoutStatus,
  SellerPayoutAccount,
} from './payout.entities';

export interface PayoutAccountResponse {
  bankBin: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  isVerified: boolean;
  updatedAt: string;
}

/** Một khoản tiền của nghệ sĩ: phần đơn bán đã giao, hoặc hóa đơn đã trả. */
export interface EarningItem {
  source: 'order' | 'invoice';
  /** seller_order id hoặc invoice id. */
  id: string;
  number: string;
  amount: number;
  /** Ngày giao hàng (đơn) / ngày trả (hóa đơn); null = đang giao. */
  settledAt: string | null;
  /** Ngày được rút. null = chưa giao xong. */
  availableAt: string | null;
}

export interface PayoutSummary {
  account: PayoutAccountResponse | null;
  holdDays: number;
  minAmount: number;
  feePercent: number;
  /** Rút được ngay. */
  available: { amount: number; items: EarningItem[] };
  /** Chưa rút được: đang giao hoặc chưa hết thời gian chờ. */
  onHold: { amount: number; items: EarningItem[] };
  /** Đã yêu cầu, chờ admin chuyển khoản. */
  inProgressAmount: number;
  paidOutAmount: number;
}

export interface PayoutResponse {
  id: string;
  seller: SellerRef;
  amount: number;
  status: PayoutStatus;
  transferReference: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
  account: PayoutAccountResponse | null;
  items: {
    source: 'order' | 'invoice';
    id: string;
    number: string;
    amount: number;
  }[];
}

interface EarningRow {
  source: 'order' | 'invoice';
  id: string;
  number: string;
  amount: string;
  settled_at: Date | null;
  ready: boolean;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Chi trả cho nghệ sĩ. Tiền được rút sau khi giao hàng thành công PAYOUT_HOLD_DAYS ngày
 * (hóa đơn: sau khi khách trả), không bị yêu cầu hoàn tiền, chưa nằm trong đợt chi nào.
 * Nghệ sĩ bấm "Rút tiền" => đợt chi trả chờ xử lý; admin chuyển khoản rồi đánh dấu đã trả.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);
  private readonly holdDays: number;
  private readonly minAmount: number;
  private readonly feePercent: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly mapper: OrderMapper,
    config: ConfigService,
  ) {
    this.holdDays = Number(config.get('PAYOUT_HOLD_DAYS', 3));
    this.minAmount = Number(config.get('PAYOUT_MIN_AMOUNT', 50000));
    this.feePercent = Number(config.get('PLATFORM_FEE_PERCENT', 10));
  }

  async getAccount(user: AuthUser): Promise<PayoutAccountResponse | null> {
    const a = await this.dataSource
      .getRepository(SellerPayoutAccount)
      .findOne({ where: { sellerId: user.id } });
    return a ? accountResponse(a) : null;
  }

  async saveAccount(
    user: AuthUser,
    dto: SavePayoutAccountDto,
  ): Promise<PayoutAccountResponse> {
    return this.dataSource.transaction(async (m) => {
      const busy = await m.exists(Payout, {
        where: {
          sellerId: user.id,
          status: In([PayoutStatus.Pending, PayoutStatus.Processing]),
        },
      });
      if (busy) {
        throw new BadRequestException(
          'Đang có yêu cầu rút tiền chờ xử lý — đổi tài khoản sau khi xử lý xong',
        );
      }
      const existing = await m.findOne(SellerPayoutAccount, {
        where: { sellerId: user.id },
      });
      const a =
        existing ?? m.create(SellerPayoutAccount, { sellerId: user.id });
      const changed =
        !existing ||
        existing.bankBin !== dto.bankBin ||
        existing.accountNumber !== dto.accountNumber ||
        existing.accountName !== dto.accountName;
      Object.assign(a, dto);
      if (changed) a.isVerified = false;
      return accountResponse(await m.save(a));
    });
  }

  async summary(user: AuthUser): Promise<PayoutSummary> {
    const m = this.dataSource.manager;
    const [account, rows, totals] = await Promise.all([
      this.getAccount(user),
      this.earnings(m, user.id),
      m.query<{ status: PayoutStatus; amount: string }[]>(
        `SELECT status, COALESCE(SUM(amount), 0) AS amount FROM payouts
          WHERE seller_id = $1 GROUP BY status`,
        [user.id],
      ),
    ]);
    const sum = (s: PayoutStatus[]) =>
      totals
        .filter((t) => s.includes(t.status))
        .reduce((n, t) => n + Number(t.amount), 0);
    const toItem = (r: EarningRow): EarningItem => ({
      source: r.source,
      id: r.id,
      number: r.number,
      amount: Number(r.amount),
      settledAt: iso(r.settled_at),
      availableAt: r.settled_at
        ? new Date(
            r.settled_at.getTime() + this.holdDays * 86_400_000,
          ).toISOString()
        : null,
    });
    const ready = rows.filter((r) => r.ready).map(toItem);
    const hold = rows.filter((r) => !r.ready).map(toItem);
    return {
      account,
      holdDays: this.holdDays,
      minAmount: this.minAmount,
      feePercent: this.feePercent,
      available: { amount: total(ready), items: ready },
      onHold: { amount: total(hold), items: hold },
      inProgressAmount: sum([PayoutStatus.Pending, PayoutStatus.Processing]),
      paidOutAmount: sum([PayoutStatus.Paid]),
    };
  }

  /** Nghệ sĩ rút toàn bộ số tiền đang rút được. */
  async request(user: AuthUser): Promise<PayoutResponse> {
    const id = await this.dataSource.transaction(async (m) => {
      // Một nghệ sĩ bấm 2 lần cùng lúc => lần sau chờ lần trước xong (không tạo 2 đợt trùng khoản)
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `payout:${user.id}`,
      ]);
      const account = await m.findOne(SellerPayoutAccount, {
        where: { sellerId: user.id },
      });
      if (!account) {
        throw new BadRequestException(
          'Vui lòng thêm tài khoản ngân hàng nhận tiền trước',
        );
      }
      const ready = (await this.earnings(m, user.id)).filter((r) => r.ready);
      const amount = ready.reduce((n, r) => n + Number(r.amount), 0);
      if (amount <= 0)
        throw new BadRequestException('Chưa có khoản nào rút được');
      if (amount < this.minAmount) {
        throw new BadRequestException(
          `Số tiền rút tối thiểu ${formatVnd(this.minAmount)}`,
        );
      }
      const payout = await m.save(
        m.create(Payout, {
          sellerId: user.id,
          payoutAccountId: account.id,
          amount,
          status: PayoutStatus.Pending,
        }),
      );
      await m.insert(
        PayoutItem,
        ready.map((r) => ({
          payoutId: payout.id,
          sellerOrderId: r.source === 'order' ? r.id : null,
          invoiceId: r.source === 'invoice' ? r.id : null,
          amount: Number(r.amount),
        })),
      );
      this.logger.log(`Nghệ sĩ ${user.id} yêu cầu rút ${amount} đ`);
      return payout.id;
    });
    return this.get(id);
  }

  async listMine(
    user: AuthUser,
    q: PayoutListQueryDto,
  ): Promise<Page<PayoutResponse>> {
    return this.page({ sellerId: user.id, status: q.status }, q);
  }

  async listAll(q: PayoutListQueryDto): Promise<Page<PayoutResponse>> {
    return this.page({ status: q.status }, q);
  }

  async markProcessing(id: string): Promise<PayoutResponse> {
    await this.transition(id, [PayoutStatus.Pending], (p) => {
      p.status = PayoutStatus.Processing;
    });
    return this.get(id);
  }

  async markPaid(id: string, dto: MarkPayoutPaidDto): Promise<PayoutResponse> {
    await this.transition(
      id,
      [PayoutStatus.Pending, PayoutStatus.Processing],
      async (p, m) => {
        p.status = PayoutStatus.Paid;
        p.transferReference = dto.transferReference;
        p.paidAt = new Date();
        // Chuyển khoản thành công => tài khoản đã đúng
        await m.update(
          SellerPayoutAccount,
          { id: p.payoutAccountId },
          { isVerified: true },
        );
      },
    );
    return this.get(id);
  }

  /** Chuyển khoản lỗi (sai số tài khoản...): các khoản quay lại "rút được". */
  async markFailed(
    id: string,
    dto: MarkPayoutFailedDto,
  ): Promise<PayoutResponse> {
    await this.transition(
      id,
      [PayoutStatus.Pending, PayoutStatus.Processing],
      async (p, m) => {
        p.status = PayoutStatus.Failed;
        p.failureReason = dto.reason;
        await m.delete(PayoutItem, { payoutId: p.id });
      },
    );
    return this.get(id);
  }

  async get(id: string): Promise<PayoutResponse> {
    const p = await this.dataSource
      .getRepository(Payout)
      .findOne({ where: { id } });
    if (!p) throw new NotFoundException('Không tìm thấy đợt chi trả');
    const [res] = await this.responses([p]);
    return res;
  }

  // ---------------------------------------------------------------

  /**
   * Các khoản chưa chi của nghệ sĩ: phần đơn đã thanh toán (chưa hủy) và hóa đơn đã trả,
   * không có hoàn tiền đang chờ / đã hoàn. ready = giao xong (hóa đơn: trả xong) đủ số ngày chờ.
   */
  private earnings(m: EntityManager, sellerId: string): Promise<EarningRow[]> {
    return m
      .query<EarningRow[]>(
        `SELECT 'order' AS source, so.id, o.order_number AS number,
                so.seller_net_amount AS amount, so.delivered_at AS settled_at,
                (so.status = 'delivered' AND so.delivered_at <= now() - make_interval(days => $2)) AS ready
           FROM seller_orders so
           JOIN orders o ON o.id = so.order_id
          WHERE so.seller_id = $1
            AND so.status IN ('confirmed', 'shipped', 'delivered')
            AND o.status IN ('paid', 'completed')
            AND NOT EXISTS (SELECT 1 FROM payout_items pi WHERE pi.seller_order_id = so.id)
            AND NOT EXISTS (
              SELECT 1 FROM refunds r JOIN payments p ON p.id = r.payment_id
               WHERE p.order_id = o.id AND r.status IN ('pending', 'completed'))
         UNION ALL
         SELECT 'invoice', i.id, i.invoice_number,
                i.total_amount - ROUND(i.total_amount * $3::numeric / 100), i.paid_at,
                i.paid_at <= now() - make_interval(days => $2)
           FROM invoices i
          WHERE i.seller_id = $1 AND i.status = 'paid'
            AND NOT EXISTS (SELECT 1 FROM payout_items pi WHERE pi.invoice_id = i.id)
            AND NOT EXISTS (
              SELECT 1 FROM refunds r JOIN payments p ON p.id = r.payment_id
               WHERE p.invoice_id = i.id AND r.status IN ('pending', 'completed'))
          ORDER BY settled_at NULLS LAST`,
        [sellerId, this.holdDays, this.feePercent],
      )
      .then((rows) =>
        rows.map((r) => ({
          ...r,
          settled_at: r.settled_at ? new Date(r.settled_at) : null,
        })),
      );
  }

  private async transition(
    id: string,
    from: PayoutStatus[],
    apply: (p: Payout, m: EntityManager) => void | Promise<void>,
  ): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const p = await m.findOne(Payout, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!p) throw new NotFoundException('Không tìm thấy đợt chi trả');
      if (!from.includes(p.status))
        throw new BadRequestException('Đợt chi trả đã được xử lý');
      await apply(p, m);
      await m.save(p);
    });
  }

  private async page(
    where: { sellerId?: string; status?: string },
    q: PayoutListQueryDto,
  ): Promise<Page<PayoutResponse>> {
    const [rows, total] = await this.dataSource
      .getRepository(Payout)
      .findAndCount({
        where: {
          ...(where.sellerId ? { sellerId: where.sellerId } : {}),
          ...(where.status ? { status: where.status as PayoutStatus } : {}),
        },
        order: { createdAt: 'DESC' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      });
    return toPage(await this.responses(rows), total, q);
  }

  private async responses(rows: Payout[]): Promise<PayoutResponse[]> {
    if (!rows.length) return [];
    const m = this.dataSource.manager;
    const ids = rows.map((r) => r.id);
    const [accounts, items, sellers] = await Promise.all([
      m.findBy(SellerPayoutAccount, {
        id: In(rows.map((r) => r.payoutAccountId)),
      }),
      m.query<
        {
          payout_id: string;
          seller_order_id: string | null;
          invoice_id: string | null;
          amount: string;
          number: string;
        }[]
      >(
        `SELECT pi.payout_id, pi.seller_order_id, pi.invoice_id, pi.amount,
                COALESCE(o.order_number, i.invoice_number) AS number
           FROM payout_items pi
           LEFT JOIN seller_orders so ON so.id = pi.seller_order_id
           LEFT JOIN orders o ON o.id = so.order_id
           LEFT JOIN invoices i ON i.id = pi.invoice_id
          WHERE pi.payout_id = ANY($1)`,
        [ids],
      ),
      this.mapper.sellers(
        m,
        rows.map((r) => r.sellerId),
      ),
    ]);
    return rows.map((p) => {
      const a = accounts.find((x) => x.id === p.payoutAccountId);
      return {
        id: p.id,
        seller: sellers.get(p.sellerId)!,
        amount: p.amount,
        status: p.status,
        transferReference: p.transferReference,
        failureReason: p.failureReason,
        paidAt: iso(p.paidAt),
        createdAt: p.createdAt.toISOString(),
        account: a ? accountResponse(a) : null,
        items: items
          .filter((i) => i.payout_id === p.id)
          .map((i) => ({
            source: i.seller_order_id
              ? ('order' as const)
              : ('invoice' as const),
            id: (i.seller_order_id ?? i.invoice_id)!,
            number: i.number,
            amount: Number(i.amount),
          })),
      };
    });
  }
}

function total(items: EarningItem[]): number {
  return items.reduce((n, i) => n + i.amount, 0);
}

function accountResponse(a: SellerPayoutAccount): PayoutAccountResponse {
  return {
    bankBin: a.bankBin,
    bankName: a.bankName,
    accountNumber: a.accountNumber,
    accountName: a.accountName,
    isVerified: a.isVerified,
    updatedAt: a.updatedAt.toISOString(),
  };
}
