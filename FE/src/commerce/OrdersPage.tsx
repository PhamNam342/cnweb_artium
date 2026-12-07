import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { ordersApi } from './commerce-api';
import { formatDateTime, STAGE_LABEL, vnd } from './labels';
import type { Order } from './types';

const TABS = [
  { id: '', label: 'Tất cả' },
  { id: 'pending_payment', label: 'Chờ thanh toán' },
  { id: 'paid', label: 'Đang xử lý' },
  { id: 'completed', label: 'Hoàn tất' },
  { id: 'cancelled', label: 'Đã hủy' },
];

/** Đơn mua của tôi. */
export function OrdersPage() {
  const [tab, setTab] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Order[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const key = `${tab}|${page}`;
  const [loadedKey, setLoadedKey] = useState('');
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const error = failure?.key === key ? failure.message : null;
  const loading = loadedKey !== key && !error;

  useEffect(() => {
    const ctrl = new AbortController();
    ordersApi.list({ status: tab || undefined, page }, ctrl.signal).then(
      (r) => {
        setItems((prev) => (page === 1 ? r.items : [...prev, ...r.items]));
        setTotalPages(r.totalPages);
        setLoadedKey(key);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setFailure({
            key,
            message: e instanceof ApiError ? e.message : 'Không tải được đơn mua',
          });
      },
    );
    return () => ctrl.abort();
  }, [tab, page, key]);

  return (
    <div className="commerce-page">
      <header className="page-head">
        <h1 className="page-head__title">Đơn mua</h1>
      </header>
      <div className="tabs" role="tablist" aria-label="Lọc đơn mua">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setItems([]);
              setPage(1);
              setTab(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {error && <p className="alert alert--error">{error}</p>}
      {!loading && !error && items.length === 0 ? (
        <div className="empty">
          <p className="empty__title">Chưa có đơn nào.</p>
          <Link to="/home" className="btn btn--outline">
            Khám phá tác phẩm
          </Link>
        </div>
      ) : (
        <ul className="order-list">
          {items.map((o) => {
            const lines = o.sellerOrders.flatMap((s) => s.items);
            return (
              <li key={o.id}>
                <Link to={`/orders/${o.id}`} className="order-row">
                  <span className="order-row__thumbs">
                    {lines
                      .slice(0, 3)
                      .map((l) =>
                        l.imageUrl ? (
                          <img key={l.artworkId} src={l.imageUrl} alt="" />
                        ) : (
                          <span key={l.artworkId} />
                        ),
                      )}
                  </span>
                  <span className="order-row__body">
                    <strong>{lines.map((l) => l.title).join(', ')}</strong>
                    <small>
                      {o.orderNumber} · {formatDateTime(o.createdAt)} ·{' '}
                      {o.sellerOrders.map((s) => s.seller.displayName).join(', ')}
                    </small>
                  </span>
                  <span className="order-row__side">
                    <span className="order-stage" data-stage={o.stage}>
                      {STAGE_LABEL[o.stage]}
                    </span>
                    <strong>{vnd(o.totalAmount)}</strong>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {loading && <p className="field__hint">Đang tải…</p>}
      {!loading && page < totalPages && (
        <button type="button" className="btn btn--outline" onClick={() => setPage((p) => p + 1)}>
          Xem thêm
        </button>
      )}
    </div>
  );
}
