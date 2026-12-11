import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { vnd } from '../commerce/labels';
import { Icon, type IconName } from '../components/Icon';
import { ApiError } from '../lib/api';
import {
  adminStatsApi,
  adminUsersApi,
  REASON_LABEL,
  type ArtworkStats,
  type ReportReason,
  type ReportStats,
  type SalesStats,
  type UserStats,
} from './admin-api';
import { BarChart } from './BarChart';
import { compact } from './chart-utils';

const PERIODS = [7, 30, 90] as const;
type Period = (typeof PERIODS)[number];

type Loaded<T> = { data: T } | { error: string } | null;

function useStat<T>(load: (days: number, s: AbortSignal) => Promise<T>, days: number) {
  const [v, setV] = useState<Loaded<T>>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    load(days, ctrl.signal).then(
      (data) => setV({ data }),
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setV({ error: e instanceof ApiError ? e.message : 'Không tải được số liệu' });
      },
    );
    return () => ctrl.abort();
  }, [load, days]);
  return v;
}

const loadSales = (d: number, s: AbortSignal) => adminStatsApi.sales(d, s);
const loadUsers = (d: number, s: AbortSignal) => adminUsersApi.stats(d, s);
const loadArtworks = (d: number, s: AbortSignal) => adminStatsApi.artworks(d, s);
const loadReports = (d: number, s: AbortSignal) => adminStatsApi.reports(d, s);

/**
 * Tổng quan sàn: số liệu bán hàng, người dùng, tác phẩm, kiểm duyệt trong kỳ + việc cần xử lý.
 * Mỗi khối gọi một service riêng — service nào lỗi thì chỉ khối đó báo lỗi.
 */
export function OverviewTab({ go }: { go: (tab: string) => void }) {
  const [days, setDays] = useState<Period>(30);
  const sales = useStat<SalesStats>(loadSales, days);
  const users = useStat<UserStats>(loadUsers, days);
  const artworks = useStat<ArtworkStats>(loadArtworks, days);
  const reports = useStat<ReportStats>(loadReports, days);
  const S = ok(sales);
  const U = ok(users);
  const A = ok(artworks);
  const R = ok(reports);

  const todos: { icon: IconName; label: string; count: number; detail?: string; tab: string }[] =
    [];
  if (U && U.pendingVerification > 0)
    todos.push({
      icon: 'shield',
      label: 'Nghệ sĩ chờ xác minh',
      count: U.pendingVerification,
      tab: 'verifications',
    });
  if (R && R.openTargets > 0)
    todos.push({
      icon: 'flag',
      label: 'Nội dung bị báo cáo',
      count: R.openTargets,
      detail: `${R.open} báo cáo`,
      tab: 'moderation',
    });
  if (S && S.pending.refunds > 0)
    todos.push({
      icon: 'refund',
      label: 'Yêu cầu hoàn tiền',
      count: S.pending.refunds,
      detail: vnd(S.pending.refundAmount),
      tab: 'refunds',
    });
  if (S && S.pending.payouts > 0)
    todos.push({
      icon: 'wallet',
      label: 'Đợt chi trả cho nghệ sĩ',
      count: S.pending.payouts,
      detail: vnd(S.pending.payoutAmount),
      tab: 'payouts',
    });

  return (
    <div className="admin-overview">
      <div className="admin-bar">
        <div className="crm-tabs" role="tablist" aria-label="Kỳ thống kê">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              className="crm-tab"
              aria-selected={days === p}
              onClick={() => setDays(p)}
            >
              {p} ngày
            </button>
          ))}
        </div>
        <span className="ev-muted">Tính cả hôm nay, theo giờ Việt Nam</span>
      </div>

      <section className="admin-tiles" aria-label="Chỉ số chính">
        <Tile
          label="Doanh thu sàn (GMV)"
          value={S && compactVnd(S.gmv)}
          title={S && vnd(S.gmv)}
          state={sales}
        />
        <Tile
          label="Đơn đã thanh toán"
          value={S && S.paidOrders.toLocaleString('vi-VN')}
          state={sales}
        />
        <Tile
          label="Phí sàn thu được"
          value={S && compactVnd(S.platformFee)}
          title={S && vnd(S.platformFee)}
          state={sales}
        />
        <Tile
          label="Người dùng mới"
          value={U && U.newInPeriod.toLocaleString('vi-VN')}
          state={users}
        />
        <Tile
          label="Tác phẩm mới đăng"
          value={A && A.newInPeriod.toLocaleString('vi-VN')}
          state={artworks}
        />
        <Tile label="Báo cáo đang mở" value={R && R.open.toLocaleString('vi-VN')} state={reports} />
      </section>

      <div className="admin-grid">
        <section className="crm-card admin-card">
          <h2 className="admin-card__title">Doanh thu theo ngày</h2>
          {S ? (
            <>
              <BarChart
                title="Giá trị đơn đã thanh toán"
                data={S.daily.map((d) => ({ date: d.date, value: d.gmv }))}
                format={vnd}
              />
              <dl className="admin-facts">
                <div>
                  <dt>Giá trị đơn trung bình</dt>
                  <dd>{vnd(S.averageOrderValue)}</dd>
                </div>
                <div>
                  <dt>Người mua</dt>
                  <dd>{S.buyers.toLocaleString('vi-VN')}</dd>
                </div>
                <div>
                  <dt>Đã hoàn tiền</dt>
                  <dd>{vnd(S.refunded)}</dd>
                </div>
              </dl>
            </>
          ) : (
            <Placeholder state={sales} />
          )}
        </section>

        <section className="crm-card admin-card">
          <h2 className="admin-card__title">Việc cần xử lý</h2>
          {!U && !R && !S ? (
            <Placeholder state={sales ?? users} />
          ) : todos.length === 0 ? (
            <p className="admin-empty">
              <Icon name="check" size={20} aria-hidden /> Không có việc nào đang chờ.
            </p>
          ) : (
            <ul className="admin-todos">
              {todos.map((t) => (
                <li key={t.tab}>
                  <button type="button" className="admin-todo" onClick={() => go(t.tab)}>
                    <Icon name={t.icon} size={20} aria-hidden />
                    <span className="admin-todo__label">
                      {t.label}
                      {t.detail && <small>{t.detail}</small>}
                    </span>
                    <strong className="admin-todo__count">{t.count}</strong>
                    <Icon name="chevronRight" size={16} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {S && (S.pending.lateShipments > 0 || S.pending.awaitingPayment > 0) && (
            <p className="ev-hint">
              {S.pending.lateShipments > 0 &&
                `${S.pending.lateShipments} đơn đã thanh toán quá 3 ngày chưa gửi hàng. `}
              {S.pending.awaitingPayment > 0 &&
                `${S.pending.awaitingPayment} đơn đang chờ thanh toán.`}
            </p>
          )}
        </section>

        <section className="crm-card admin-card">
          <h2 className="admin-card__title">Người dùng</h2>
          {U ? (
            <>
              <BarChart
                title="Đăng ký mới theo ngày"
                data={U.daily.map((d) => ({ date: d.date, value: d.signups }))}
              />
              <dl className="admin-facts">
                <div>
                  <dt>Tổng tài khoản</dt>
                  <dd>{U.total.toLocaleString('vi-VN')}</dd>
                </div>
                <div>
                  <dt>Nghệ sĩ / Nhà sưu tầm</dt>
                  <dd>
                    {U.byRole.seller.toLocaleString('vi-VN')} /{' '}
                    {U.byRole.collector.toLocaleString('vi-VN')}
                  </dd>
                </div>
                <div>
                  <dt>Hoạt động 7 ngày</dt>
                  <dd>{U.activeLast7Days.toLocaleString('vi-VN')}</dd>
                </div>
                <div>
                  <dt>Đang bị khóa</dt>
                  <dd>{U.suspended.toLocaleString('vi-VN')}</dd>
                </div>
              </dl>
            </>
          ) : (
            <Placeholder state={users} />
          )}
        </section>

        <section className="crm-card admin-card">
          <h2 className="admin-card__title">Nghệ sĩ bán chạy</h2>
          {S ? (
            S.topSellers.length === 0 ? (
              <p className="admin-empty">Chưa có đơn nào trong kỳ.</p>
            ) : (
              <ol className="admin-rank">
                {S.topSellers.map((t, i) => (
                  <li key={t.sellerId}>
                    <span className="admin-rank__n">{i + 1}</span>
                    <span className="admin-rank__name">
                      {t.slug ? (
                        <Link to={`/artists/${t.slug}`}>{t.displayName ?? t.slug}</Link>
                      ) : (
                        (t.displayName ?? 'Nghệ sĩ')
                      )}
                      <small>{t.orders} đơn</small>
                    </span>
                    <strong>{vnd(t.revenue)}</strong>
                  </li>
                ))}
              </ol>
            )
          ) : (
            <Placeholder state={sales} />
          )}
          {A && (
            <dl className="admin-facts">
              <div>
                <dt>Tác phẩm công khai</dt>
                <dd>{A.public.toLocaleString('vi-VN')}</dd>
              </div>
              <div>
                <dt>Đã bán hết</dt>
                <dd>{A.soldOut.toLocaleString('vi-VN')}</dd>
              </div>
              <div>
                <dt>Bị ẩn</dt>
                <dd>{A.hidden.toLocaleString('vi-VN')}</dd>
              </div>
            </dl>
          )}
        </section>

        {R && Object.keys(R.byReason).length > 0 && (
          <section className="crm-card admin-card">
            <h2 className="admin-card__title">Báo cáo đang mở theo lý do</h2>
            <ul className="admin-reasons">
              {Object.entries(R.byReason)
                .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
                .map(([reason, n]) => (
                  <li key={reason}>
                    <span>{REASON_LABEL[reason as ReportReason]}</span>
                    <span
                      className="admin-reasons__bar"
                      style={{ width: `${((n ?? 0) / R.open) * 100}%` }}
                      aria-hidden
                    />
                    <strong>{n}</strong>
                  </li>
                ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

function ok<T>(v: Loaded<T>): T | null {
  return v && 'data' in v ? v.data : null;
}

function compactVnd(n: number): string {
  return `${compact(n)} ₫`;
}

function Tile({
  label,
  value,
  title,
  state,
}: {
  label: string;
  value: string | null;
  title?: string | null;
  state: Loaded<unknown>;
}) {
  return (
    <div className="admin-tile" title={title ?? undefined}>
      <strong className="admin-tile__value">
        {value ?? (state && 'error' in state ? '—' : '…')}
      </strong>
      <span className="admin-tile__label">{label}</span>
    </div>
  );
}

function Placeholder({ state }: { state: Loaded<unknown> }) {
  if (state && 'error' in state)
    return (
      <p className="alert alert--error" role="alert">
        {state.error}
      </p>
    );
  return <p className="field__hint">Đang tải…</p>;
}
