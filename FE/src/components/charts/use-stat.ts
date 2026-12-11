import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';

/** Kết quả tải một khối số liệu: null = đang tải. */
export type Loaded<T> = { data: T } | { error: string } | null;

/**
 * Tải số liệu theo kỳ (số ngày); đổi kỳ thì tải lại, hủy yêu cầu cũ.
 * `load` phải ổn định (khai báo ngoài component) để không tải lặp.
 */
export function useStat<T>(
  load: (days: number, s: AbortSignal) => Promise<T>,
  days: number,
): Loaded<T> {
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

export function ok<T>(v: Loaded<T>): T | null {
  return v && 'data' in v ? v.data : null;
}
