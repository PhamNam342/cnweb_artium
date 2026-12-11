/** "2026-12-05" -> "05/12". */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

/** 1 250 000 -> "1,3tr"; 12 000 -> "12k". */
export function compact(n: number): string {
  if (n >= 1e9) return `${trim(n / 1e9)}tỷ`;
  if (n >= 1e6) return `${trim(n / 1e6)}tr`;
  if (n >= 1e3) return `${trim(n / 1e3)}k`;
  return trim(n);
}

function trim(n: number): string {
  return (Math.round(n * 10) / 10).toLocaleString('vi-VN');
}

/** Làm tròn trục lên số "đẹp" (1, 2, 5 × 10^k); tối thiểu 4 để trục 0 không dẹt. */
export function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
