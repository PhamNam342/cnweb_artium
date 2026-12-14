import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Dialog } from '../components/Dialog';
import { ApiError } from '../lib/api';
import { sellerOrdersApi, type SellerOrderPage } from './commerce-api';
import { addressText, CARRIERS, formatDateTime, vnd } from './labels';
import type { SellerOrder } from './types';

type Tab = 'confirmed' | 'shipped' | 'delivered';
const TABS: { id: Tab; label: string }[] = [
  { id: 'confirmed', label: 'Chờ gửi hàng' },
  { id: 'shipped', label: 'Đang giao' },
  { id: 'delivered', label: 'Đã giao' },
];

/** Đơn bán của nghệ sĩ (chỉ đơn đã thanh toán): gửi hàng kèm mã vận đơn, xác nhận đã giao. */
export function SellerOrdersPage() {
  const [tab, setTab] = useState<Tab>('confirmed');
  const [data, setData] = useState<SellerOrderPage | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [shipping, setShipping] = useState<SellerOrder | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    sellerOrdersApi.list(tab, 1, ctrl.signal).then(setData, (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được đơn bán');
    });
    return () => ctrl.abort();
  }, [tab, reload]);

  async function deliver(s: SellerOrder) {
    if (!window.confirm(`Xác nhận đơn ${s.orderNumber} đã giao tới người mua?`)) return;
    try {
      await sellerOrdersApi.deliver(s.id);
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không cập nhật được');
    }
  }

  return (
    <div className="commerce-page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Đơn bán</h1>
          <p className="page-head__desc">
            Đơn đã được thanh toán. Gửi hàng và nhập mã vận đơn để người mua theo dõi.
          </p>
        </div>
      </header>
      <div className="tabs" role="tablist" aria-label="Trạng thái đơn bán">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {data && data.counts[t.id] > 0 && (
              <span className="tab__count">{data.counts[t.id]}</span>
            )}
          </button>
        ))}
      </div>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        <p className="field__hint">Đang tải…</p>
      ) : data.items.length === 0 ? (
        <div className="empty">
          <p className="empty__title">
            {tab === 'confirmed'
              ? 'Không có đơn nào cần gửi.'
              : tab === 'shipped'
                ? 'Không có đơn đang giao.'
                : 'Chưa có đơn đã giao.'}
          </p>
        </div>
      ) : (
        <ul className="order-list">
          {data.items.map((s) => (
            <li key={s.id} className="order-card">
              <div className="order-card__head">
                <div>
                  <h2 className="order-card__seller">Đơn {s.orderNumber}</h2>
                  <p className="field__hint">
                    Thanh toán {s.paidAt ? formatDateTime(s.paidAt) : '—'}
                  </p>
                </div>
                <strong>Bạn nhận {vnd(s.sellerNetAmount)}</strong>
              </div>
              <ul className="line-list">
                {s.items.map((i) => (
                  <li key={i.artworkId} className="line">
                    <Link to={`/artworks/${i.artworkId}`} className="line__thumb">
                      {i.imageUrl ? <img src={i.imageUrl} alt="" /> : <span />}
                    </Link>
                    <div className="line__body">
                      <span className="line__title">{i.title}</span>
                      <span className="line__price">
                        {vnd(i.unitPrice)}
                        {i.quantity > 1 && ` × ${i.quantity}`}
                      </span>
                    </div>
                    <span className="line__total">{vnd(i.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              {s.shippingAddress && (
                <p className="ship-to">
                  <strong>Giao tới:</strong> {s.shippingAddress.fullName} ·{' '}
                  {s.shippingAddress.phone} · {addressText(s.shippingAddress)}
                  {s.buyerNote && (
                    <>
                      <br />
                      <strong>Ghi chú:</strong> {s.buyerNote}
                    </>
                  )}
                </p>
              )}
              <p className="field__hint">
                Tạm tính {vnd(s.subtotalAmount)} · Phí sàn {vnd(s.platformFeeAmount)}
              </p>
              {s.status === 'confirmed' && (
                <button type="button" className="btn btn--primary" onClick={() => setShipping(s)}>
                  Gửi hàng
                </button>
              )}
              {s.status === 'shipped' && (
                <div className="ship-info">
                  <span>
                    {s.carrier} · <strong>{s.trackingNumber}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    onClick={() => void deliver(s)}
                  >
                    Đã giao
                  </button>
                </div>
              )}
              {s.status === 'delivered' && s.deliveredAt && (
                <p className="field__hint">Đã giao {formatDateTime(s.deliveredAt)}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {shipping && (
        <ShipDialog
          order={shipping}
          onClose={() => setShipping(null)}
          onDone={() => {
            setShipping(null);
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

export function ShipDialog({
  order,
  onClose,
  onDone,
}: {
  order: SellerOrder;
  onClose: () => void;
  onDone: () => void;
}) {
  const [carrier, setCarrier] = useState(CARRIERS[0]);
  const [other, setOther] = useState('');
  const [tracking, setTracking] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = carrier === 'Khác' ? other.trim() : carrier;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (name.length < 2) return setError('Vui lòng nhập đơn vị vận chuyển');
    if (tracking.trim().length < 3) return setError('Mã vận đơn từ 3 ký tự');
    setBusy(true);
    setError(null);
    try {
      await sellerOrdersApi.ship(order.id, { carrier: name, trackingNumber: tracking.trim() });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không cập nhật được');
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Gửi hàng — đơn ${order.orderNumber}`} onClose={onClose}>
      <form className="dialog-form" onSubmit={(e) => void submit(e)} noValidate>
        <label className="field">
          <span className="field__label">Đơn vị vận chuyển</span>
          <select className="input" value={carrier} onChange={(e) => setCarrier(e.target.value)}>
            {[...CARRIERS, 'Khác'].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        {carrier === 'Khác' && (
          <label className="field">
            <span className="field__label">Tên đơn vị</span>
            <input className="input" value={other} onChange={(e) => setOther(e.target.value)} />
          </label>
        )}
        <label className="field">
          <span className="field__label">Mã vận đơn</span>
          <input
            className="input"
            value={tracking}
            placeholder="VD: GHN123456789"
            onChange={(e) => setTracking(e.target.value)}
            autoFocus
          />
        </label>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <div className="modal__footer-actions">
          <button type="button" className="btn btn--outline" onClick={onClose}>
            Hủy
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Đang lưu…' : 'Xác nhận đã gửi'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
