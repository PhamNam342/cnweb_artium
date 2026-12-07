import type { RefObject } from 'react';

/** Điểm mốc tải thêm + spinner + lỗi "Thử lại" ở cuối danh sách cuộn vô hạn. */
export function FeedFooter({
  sentinel,
  count,
  hasMore,
  loading,
  error,
  onRetry,
}: {
  sentinel: RefObject<HTMLDivElement | null>;
  count: number;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (count === 0) return null;
  return (
    <>
      {hasMore && (
        <div ref={sentinel} className="x-feed__more">
          {loading && <span className="spinner" role="status" aria-label="Đang tải thêm" />}
        </div>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}{' '}
          <button type="button" className="btn-link" onClick={onRetry}>
            Thử lại
          </button>
        </p>
      )}
    </>
  );
}
