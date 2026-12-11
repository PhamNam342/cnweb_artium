import type { Loaded } from './use-stat';

/** Ô số liệu (Figma "Statistic Card": số đậm + nhãn, nền #fafafa). */
export function StatTile({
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
    <div className="stat-tile" title={title ?? undefined}>
      <strong className="stat-tile__value">
        {value ?? (state && 'error' in state ? '—' : '…')}
      </strong>
      <span className="stat-tile__label">{label}</span>
    </div>
  );
}

/** Chỗ giữ chỗ khi khối số liệu đang tải hoặc lỗi. */
export function StatPlaceholder({ state }: { state: Loaded<unknown> }) {
  if (state && 'error' in state)
    return (
      <p className="alert alert--error" role="alert">
        {state.error}
      </p>
    );
  return <p className="field__hint">Đang tải…</p>;
}
