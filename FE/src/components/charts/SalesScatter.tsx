import { useId, useState } from 'react';
import { compact, niceMax } from './chart-utils';

export interface ScatterPoint {
  key: string;
  label: string;
  value: number;
  /** Dòng phụ trong chú thích khi rê chuột (vd. ngày bán). */
  detail?: string;
}

/**
 * Biểu đồ chấm "Last Five Sales" (Figma Sales Portfolio 7): nền #f6f6f6 bo 24, lưới ô vuông mờ,
 * trục trái + đáy, chấm xanh 16px. Rê chuột / focus vào chấm để xem tên tác phẩm và giá;
 * có bảng ẩn cho trình đọc màn hình.
 */
export function SalesScatter({
  title,
  points,
  format,
}: {
  title: string;
  points: ScatterPoint[];
  format: (n: number) => string;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const W = 560;
  const H = 400;
  const padL = 64;
  const padR = 32;
  const padT = 72;
  const padB = 32;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  // Các chấm đặt cách đều, căn giữa vùng vẽ như Figma.
  const gap = plotW / (Math.max(points.length, 5) + 1);
  const x0 = padL + (plotW - gap * (points.length - 1)) / 2;
  const x = (i: number) => x0 + i * gap;
  const h = hover !== null ? points[hover] : null;

  return (
    <figure className="scatter" aria-labelledby={`${id}-t`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="scatter__svg"
        role="img"
        aria-labelledby={`${id}-t`}
      >
        <defs>
          <pattern id={`${id}-grid`} width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M40 0H0V40" fill="none" className="scatter__grid" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill={`url(#${id}-grid)`} />
        <text id={`${id}-t`} x={28} y={30} className="scatter__title">
          {title}
        </text>
        {ticks.map((t) => (
          <text key={t} x={padL - 12} y={y(t) + 4} className="scatter__tick" textAnchor="end">
            {compact(t)}
          </text>
        ))}
        <path
          d={`M${padL} ${padT - 16} V${padT + plotH - 8} Q${padL} ${padT + plotH} ${padL + 8} ${padT + plotH} H${W - padR}`}
          className="scatter__axis"
        />
        {points.map((p, i) => (
          <circle
            key={p.key}
            cx={x(i)}
            cy={y(p.value)}
            r={8}
            className="scatter__dot"
            data-active={hover === i || undefined}
            tabIndex={0}
            aria-label={`${p.label}: ${format(p.value)}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
          />
        ))}
        {h && hover !== null && (
          <g
            pointerEvents="none"
            transform={`translate(${Math.max(70, Math.min(x(hover), W - 70))} ${y(h.value) - 18})`}
          >
            <text className="scatter__tip" textAnchor="middle">
              {format(h.value)}
            </text>
          </g>
        )}
      </svg>
      <figcaption className="scatter__caption" aria-live="polite">
        {h ? `${h.label}${h.detail ? ` · ${h.detail}` : ''}` : ' '}
      </figcaption>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Tác phẩm</th>
            <th scope="col">Giá</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.key}>
              <td>{p.label}</td>
              <td>{format(p.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
