import { useId, useMemo, useState } from 'react';
import { compact, niceMax, shortDate } from './chart-utils';

/**
 * Biểu đồ cột theo ngày, một chuỗi số liệu (theo khung biểu đồ Figma "Sales Statistics":
 * nền xám nhạt bo 24, lưới mờ, điểm dữ liệu xanh #0f6bff). Rê chuột / focus vào cột để xem giá trị;
 * có bảng ẩn cho trình đọc màn hình.
 */
export function BarChart({
  title,
  data,
  format = (n) => n.toLocaleString('vi-VN'),
  height = 180,
}: {
  title: string;
  data: { date: string; value: number }[];
  format?: (n: number) => string;
  height?: number;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const max = useMemo(() => niceMax(Math.max(0, ...data.map((d) => d.value))), [data]);
  const W = 640;
  const H = height;
  const padL = 56;
  const padB = 24;
  const padT = 8;
  const plotW = W - padL - 8;
  const plotH = H - padB - padT;
  const step = data.length ? plotW / data.length : plotW;
  const barW = Math.max(2, Math.min(18, step - 2));
  const ticks = [0, max / 2, max];
  const y = (v: number) => padT + plotH - (max ? (v / max) * plotH : 0);
  const labelEvery = Math.ceil(data.length / 7);
  const total = data.reduce((n, d) => n + d.value, 0);
  const h = hover !== null ? data[hover] : null;

  return (
    <figure className="admin-chart" aria-labelledby={`${id}-t`}>
      <figcaption className="admin-chart__head">
        <span id={`${id}-t`} className="admin-chart__title">
          {title}
        </span>
        <span className="admin-chart__value" aria-live="polite">
          {h ? `${shortDate(h.date)}: ${format(h.value)}` : `Tổng: ${format(total)}`}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="admin-chart__svg"
        role="img"
        aria-label={`${title}, tổng ${format(total)}`}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={padL}
              x2={W - 8}
              y1={y(t)}
              y2={y(t)}
              className={t === 0 ? 'admin-chart__base' : 'admin-chart__grid'}
            />
            <text x={padL - 8} y={y(t) + 4} className="admin-chart__tick" textAnchor="end">
              {compact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = padL + i * step + (step - barW) / 2;
          const top = y(d.value);
          const bh = padT + plotH - top;
          return (
            <g key={d.date}>
              {/* Vùng bắt chuột rộng hơn cột */}
              <rect
                x={padL + i * step}
                y={padT}
                width={step}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
              />
              {d.value > 0 && (
                <path
                  d={roundedTop(x, top, barW, bh, Math.min(4, barW / 2, bh))}
                  className="admin-chart__bar"
                  data-active={hover === i || undefined}
                  pointerEvents="none"
                />
              )}
              {i % labelEvery === 0 && (
                <text
                  x={padL + i * step + step / 2}
                  y={H - 6}
                  className="admin-chart__tick"
                  textAnchor="middle"
                >
                  {shortDate(d.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Ngày</th>
            <th scope="col">Giá trị</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{format(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}
