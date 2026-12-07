import { useEffect, useRef, useState } from 'react';
import type { Page } from '../artworks/types';
import { ApiError } from '../lib/api';

interface Loaded<T> {
  key: string;
  items: T[];
  page: number;
  total: number | null;
  error: string | null;
}

const blank = <T>(key: string): Loaded<T> => ({
  key,
  items: [],
  page: 0,
  total: null,
  error: null,
});

/**
 * Danh sách phân trang tự tải thêm khi phần tử `sentinel` lọt vào gần màn hình.
 * `key` đổi (bộ lọc mới) => bỏ dữ liệu cũ, tải lại từ trang 1.
 */
export function useInfinite<T>(
  key: string,
  fetchPage: (page: number, signal: AbortSignal) => Promise<Page<T>>,
) {
  const [data, setData] = useState<Loaded<T>>(() => blank<T>(key));
  const [req, setReq] = useState({ key, page: 1 });
  const sentinel = useRef<HTMLDivElement>(null);
  const fetchRef = useRef(fetchPage);
  useEffect(() => {
    fetchRef.current = fetchPage;
  });

  const cur = data.key === key ? data : blank<T>(key);
  const wanted = req.key === key ? req.page : 1;
  const hasMore = cur.total === null || cur.items.length < cur.total;
  const loading = cur.page < wanted && hasMore && !cur.error;

  useEffect(() => {
    if (!loading) return;
    const ctrl = new AbortController();
    const page = cur.page + 1;
    const prev = cur.items;
    fetchRef.current(page, ctrl.signal).then(
      (res) =>
        setData({ key, items: [...prev, ...res.items], page, total: res.total, error: null }),
      (e: unknown) => {
        if (ctrl.signal.aborted) return;
        setData({
          key,
          items: prev,
          page: page - 1,
          total: cur.total,
          error: e instanceof ApiError ? e.message : 'Không tải được dữ liệu',
        });
      },
    );
    return () => ctrl.abort();
    // cur tính lại mỗi lần render; chạy khi đổi bộ lọc hoặc cần trang mới
  }, [key, loading, cur.page]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || loading || cur.error) return;
    const next = cur.page + 1;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setReq({ key, page: next });
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [key, hasMore, loading, cur.page, cur.error]);

  return {
    items: cur.items,
    total: cur.total,
    error: cur.error,
    loading,
    hasMore,
    sentinel,
    retry: () => setData({ ...cur, error: null }),
  };
}
