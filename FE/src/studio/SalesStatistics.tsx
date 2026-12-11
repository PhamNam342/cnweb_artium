import { vnd } from '../commerce/labels';
import { SalesScatter } from '../components/charts/SalesScatter';
import type { PublicSalesStats } from './summary-api';

/**
 * Khối "Sales Statistics" (Figma Sales Portfolio 7): bên trái tiêu đề + giá trung bình / trung vị
 * (thẻ chữ đậm), bên phải biểu đồ chấm 5 lần bán gần nhất. Không có lần bán nào thì không hiện.
 */
export function SalesStatistics({ name, stats }: { name: string; stats: PublicSalesStats }) {
  if (stats.salesCount === 0) return null;
  return (
    <section className="sales-stats" aria-label={`Thống kê bán hàng của ${name}`}>
      <div className="sales-stats__text">
        <h2 className="sales-stats__title">Thống kê bán hàng của {name}</h2>
        <p className="sales-stats__row">
          <span className="sales-stats__label">Giá tác phẩm trung bình:</span>
          <strong className="sales-stats__tag">{vnd(stats.averagePrice ?? 0)}</strong>
        </p>
        <p className="sales-stats__row">
          <span className="sales-stats__label">Giá tác phẩm trung vị:</span>
          <strong className="sales-stats__tag">{vnd(stats.medianPrice ?? 0)}</strong>
        </p>
        <p className="sales-stats__note">
          Tính trên {stats.salesCount} tác phẩm đã bán qua Artium.
        </p>
      </div>
      <div className="sales-stats__chart">
        <SalesScatter
          title={`${Math.min(stats.lastSales.length, 5)} lần bán gần nhất (₫)`}
          format={vnd}
          points={stats.lastSales.map((s, i) => ({
            key: `${s.soldAt}-${i}`,
            label: s.title,
            value: s.price,
            detail: new Date(s.soldAt).toLocaleDateString('vi-VN'),
          }))}
        />
      </div>
    </section>
  );
}
