import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { payoutsApi } from '../commerce/commerce-api';
import { vnd } from '../commerce/labels';
import type { PayoutSummary } from '../commerce/types';
import { BarChart } from '../components/charts/BarChart';
import { compact } from '../components/charts/chart-utils';
import { StatPlaceholder, StatTile } from '../components/charts/StatTile';
import { ok, useStat } from '../components/charts/use-stat';
import { Icon, type IconName } from '../components/Icon';
import { SalesStatistics } from './SalesStatistics';
import {
  summaryApi,
  type SellerArtworkSummary,
  type SellerSalesStats,
  type SellerSocialStats,
} from './summary-api';

const PERIODS = [7, 30, 90] as const;
type Period = (typeof PERIODS)[number];

const loadSales = (d: number, s: AbortSignal) => summaryApi.sales(d, s);
const loadArtworks = (d: number, s: AbortSignal) => summaryApi.artworks(d, s);
const loadSocial = (d: number, s: AbortSignal) => summaryApi.social(d, s);
const loadPayouts = (_d: number, s: AbortSignal) => payoutsApi.summary(s);

const n = (v: number) => v.toLocaleString('vi-VN');
const compactVnd = (v: number) => `${compact(v)} ₫`;

/**
 * Trang Summary của nghệ sĩ (mục "Summary" trên sidebar công cụ nghệ sĩ trong Figma):
 * việc cần làm, chỉ số chính trong kỳ, doanh thu + lượt xem theo ngày, khối "Sales Statistics",
 * tác phẩm nổi bật, sự kiện sắp tới. Mỗi khối gọi một service — lỗi khối nào báo khối đó.
 */
export function SummaryPage() {
  const { user } = useAuth();
  const [days, setDays] = useState<Period>(30);
  const sales = useStat<SellerSalesStats>(loadSales, days);
  const artworks = useStat<SellerArtworkSummary>(loadArtworks, days);
  const social = useStat<SellerSocialStats>(loadSocial, days);
  const payouts = useStat<PayoutSummary>(loadPayouts, 0);
  const S = ok(sales);
  const A = ok(artworks);
  const F = ok(social);
  const P = ok(payouts);

  const todos: { icon: IconName; label: string; detail?: string; to: string }[] = [];
  if (S && S.toShip > 0)
    todos.push({ icon: 'truck', label: `${n(S.toShip)} đơn chờ gửi hàng`, to: '/studio/orders' });
  if (P && P.available.amount > 0)
    todos.push({
      icon: 'wallet',
      label: 'Có tiền rút được',
      detail: vnd(P.available.amount),
      to: '/studio/payouts',
    });
  if (A && A.counts.drafts > 0)
    todos.push({
      icon: 'inventory',
      label: `${n(A.counts.drafts)} tác phẩm nháp chưa đăng`,
      to: '/studio/artworks',
    });
  if (A && A.counts.hidden > 0)
    todos.push({
      icon: 'flag',
      label: `${n(A.counts.hidden)} tác phẩm bị ẩn do vi phạm`,
      to: '/studio/artworks',
    });

  return (
    <div className="summary">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Tổng quan</h1>
          <p className="page-head__desc">
            Doanh thu, lượt xem và người theo dõi của bạn. Tính cả hôm nay, theo giờ Việt Nam.
          </p>
        </div>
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
      </header>

      {todos.length > 0 && (
        <ul className="summary__todos" aria-label="Việc cần làm">
          {todos.map((t) => (
            <li key={t.label}>
              <Link to={t.to} className="summary__todo">
                <Icon name={t.icon} size={20} />
                <span>{t.label}</span>
                {t.detail && <strong>{t.detail}</strong>}
                <Icon name="chevronRight" size={16} />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="stat-tiles" aria-label="Chỉ số chính">
        <StatTile
          label="Doanh thu"
          value={S && compactVnd(S.revenue)}
          title={S && vnd(S.revenue)}
          state={sales}
        />
        <StatTile label="Tác phẩm đã bán" value={S && n(S.itemsSold)} state={sales} />
        <StatTile label="Khách mua" value={S && n(S.buyers)} state={sales} />
        <StatTile label="Lượt xem tác phẩm" value={A && n(A.viewsInPeriod)} state={artworks} />
        <StatTile label="Người theo dõi mới" value={F && n(F.newFollowers)} state={social} />
        <StatTile label="Lượt đăng ký sự kiện" value={F && n(F.registrations)} state={social} />
      </section>

      <div className="summary__grid">
        <section className="crm-card summary__card">
          <h2 className="summary__title">Doanh thu theo ngày</h2>
          {S ? (
            <>
              <BarChart
                title="Doanh thu (giá bán)"
                data={S.daily.map((d) => ({ date: d.date, value: d.revenue }))}
                format={vnd}
              />
              <dl className="summary__facts">
                <div>
                  <dt>Đơn giỏ hàng</dt>
                  <dd>{n(S.orders)}</dd>
                </div>
                <div>
                  <dt>Hóa đơn đã trả</dt>
                  <dd>{n(S.invoicesPaid)}</dd>
                </div>
                <div>
                  <dt>Thực nhận từ đơn (sau phí)</dt>
                  <dd>{vnd(S.orderNet)}</dd>
                </div>
              </dl>
            </>
          ) : (
            <StatPlaceholder state={sales} />
          )}
        </section>

        <section className="crm-card summary__card">
          <h2 className="summary__title">Lượt xem tác phẩm</h2>
          {A ? (
            <>
              <BarChart
                title="Lượt xem theo ngày"
                data={A.daily.map((d) => ({ date: d.date, value: d.views }))}
              />
              <dl className="summary__facts">
                <div>
                  <dt>Đang bán</dt>
                  <dd>{n(A.counts.published)}</dd>
                </div>
                <div>
                  <dt>Hết hàng</dt>
                  <dd>{n(A.counts.soldOut)}</dd>
                </div>
                <div>
                  <dt>Tổng lượt xem</dt>
                  <dd>{n(A.totalViews)}</dd>
                </div>
                <div>
                  <dt>Tym · bình luận</dt>
                  <dd>
                    {n(A.totalLikes)} · {n(A.totalComments)}
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <StatPlaceholder state={artworks} />
          )}
        </section>
      </div>

      {S &&
        (S.salesCount > 0 ? (
          <div className="crm-card summary__card">
            <SalesStatistics name={user?.fullName ?? 'bạn'} stats={S} />
          </div>
        ) : (
          <p className="summary__empty">
            <Icon name="chartBar" size={18} /> Khi bạn bán tác phẩm đầu tiên, giá trung bình và các
            lần bán gần nhất sẽ hiện ở đây (và trên trang nghệ sĩ của bạn).
          </p>
        ))}

      <div className="summary__grid">
        <section className="crm-card summary__card">
          <h2 className="summary__title">Tác phẩm được xem nhiều</h2>
          {!A ? (
            <StatPlaceholder state={artworks} />
          ) : A.topViewed.length === 0 ? (
            <p className="summary__empty">Chưa có lượt xem nào trong {days} ngày qua.</p>
          ) : (
            <ol className="summary__list">
              {A.topViewed.map((a) => (
                <li key={a.id}>
                  <Link to={`/artworks/${a.id}`} className="summary__item">
                    {a.coverImageUrl ? (
                      <img src={a.coverImageUrl} alt="" className="summary__thumb" />
                    ) : (
                      <span className="summary__thumb" aria-hidden="true" />
                    )}
                    <span className="summary__item-title">{a.title}</span>
                    <span className="summary__item-meta">
                      <Icon name="eye" size={14} /> {n(a.views)}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="crm-card summary__card">
          <h2 className="summary__title">Bán chạy trong kỳ</h2>
          {!S ? (
            <StatPlaceholder state={sales} />
          ) : S.topArtworks.length === 0 ? (
            <p className="summary__empty">Chưa có lần bán nào trong {days} ngày qua.</p>
          ) : (
            <ol className="summary__list">
              {S.topArtworks.map((a, i) => (
                <li key={`${a.artworkId ?? a.title}-${i}`} className="summary__item">
                  <span className="summary__item-title">
                    {a.artworkId ? <Link to={`/artworks/${a.artworkId}`}>{a.title}</Link> : a.title}
                  </span>
                  <span className="summary__item-meta">
                    {n(a.sold)} × · {vnd(a.revenue)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="crm-card summary__card">
          <h2 className="summary__title">Sự kiện sắp tới</h2>
          {!F ? (
            <StatPlaceholder state={social} />
          ) : F.upcomingEvents.length === 0 ? (
            <p className="summary__empty">
              Chưa có sự kiện nào sắp diễn ra. <Link to="/events?create=1">Tạo sự kiện</Link>
            </p>
          ) : (
            <ol className="summary__list">
              {F.upcomingEvents.map((e) => (
                <li key={e.id}>
                  <Link to={`/events/${e.id}`} className="summary__item">
                    <span className="summary__item-title">{e.title}</span>
                    <span className="summary__item-meta">
                      {new Date(e.startsAt).toLocaleDateString('vi-VN')} · {n(e.registeredCount)}
                      {e.capacity ? `/${n(e.capacity)}` : ''} đăng ký
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
          {F && (
            <p className="summary__foot">
              <Icon name="userGroup" size={16} /> {n(F.followers)} người theo dõi
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
