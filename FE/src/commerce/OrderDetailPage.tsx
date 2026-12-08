import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Dialog } from '../components/Dialog';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { ordersApi, sellerOrdersApi } from './commerce-api';
import {
  addressText,
  countdown,
  formatDateTime,
  SELLER_ORDER_LABEL,
  STAGE_LABEL,
  vnd,
} from './labels';
import type { BankAccount, Order, PaymentMode } from './types';
import type { PaymentNotice } from './VnpayReturnPage';

const GATEWAY_LABEL: Partial<Record<PaymentMode, string>> = {
  payos: 'Thanh toán qua PayOS',
  vnpay: 'Thanh toán qua VNPay',
};

/** Đang giữ hàng: hỏi lại mỗi 1,5 giây, tối đa 40 lần (~1 phút). */
const POLL_MS = 1500;
const MAX_POLLS = 40;

/**
 * Chi tiết đơn mua: theo dõi giữ hàng → nút thanh toán (PayOS / VNPay / giả lập) + đếm ngược → giao hàng.
 * Quay về từ PayOS (?payment=return|cancel) thì hỏi lại PayOS một lần để cập nhật trạng thái ngay.
 * Quay về từ VNPay thì đi qua /payments/vnpay/return, kết quả được chuyển sang đây (state.paymentNotice).
 */
export function OrderDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const notice = (useLocation().state as { paymentNotice?: PaymentNotice } | null)?.paymentNotice;
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [polls, setPolls] = useState(0);
  const [refunding, setRefunding] = useState(false);

  const load = useCallback(
    (signal?: AbortSignal) =>
      ordersApi.get(id, signal).then(setOrder, (e: unknown) => {
        if (!signal?.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được đơn hàng');
      }),
    [id],
  );

  // Lần đầu (quay về từ PayOS thì hỏi lại PayOS trước)
  useEffect(() => {
    const ctrl = new AbortController();
    const back = params.get('payment');
    if (back) {
      ordersApi
        .refreshPayment(id)
        .then(setOrder, () => load(ctrl.signal))
        .finally(() => setParams({}, { replace: true }));
    } else {
      void load(ctrl.signal);
    }
    return () => ctrl.abort();
    // chỉ chạy khi đổi đơn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Đang giữ hàng: hỏi lại tới khi có link thanh toán / bị hủy
  useEffect(() => {
    if (order?.stage !== 'reserving' || polls >= MAX_POLLS) return;
    const t = setTimeout(() => {
      setPolls((n) => n + 1);
      void load();
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [order, load, polls]);

  // Đếm ngược hạn thanh toán
  useEffect(() => {
    if (order?.stage !== 'awaiting_payment') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [order?.stage]);

  async function act(op: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await op();
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không thực hiện được, vui lòng thử lại');
    } finally {
      setBusy(false);
    }
  }

  if (!order) {
    return error ? (
      <p className="alert alert--error">{error}</p>
    ) : (
      <div className="page-center" style={{ minHeight: 240 }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  const left = order.payment ? countdown(order.payment.expiresAt, now) : null;
  const pay = order.payment;
  const refund = order.refund;
  const canRefund =
    order.status === 'paid' &&
    order.sellerOrders.every((s) => s.status === 'confirmed') &&
    (!refund || refund.status === 'rejected');

  return (
    <div className="commerce-page">
      <header className="page-head">
        <div>
          <p className="field__hint">
            <Link to="/orders">← Đơn mua</Link>
          </p>
          <h1 className="page-head__title">Đơn {order.orderNumber}</h1>
          <p className="page-head__desc">Đặt lúc {formatDateTime(order.createdAt)}</p>
        </div>
        <span className="order-stage" data-stage={order.stage}>
          {STAGE_LABEL[order.stage]}
        </span>
      </header>

      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {notice && !notice.ok && order.stage === 'awaiting_payment' && (
        <p className="alert alert--error" role="alert">
          {notice.text}
        </p>
      )}

      {order.stage === 'reserving' && (
        <div className="pay-panel" role="status">
          <span className="spinner" aria-hidden="true" />
          <div>
            <strong>Đang giữ tác phẩm cho bạn…</strong>
            <p className="field__hint">
              {polls >= MAX_POLLS
                ? 'Hệ thống đang bận, hãy tải lại trang sau ít phút.'
                : 'Thường chỉ mất vài giây.'}
            </p>
          </div>
        </div>
      )}

      {order.stage === 'awaiting_payment' && pay && (
        <div className="pay-panel pay-panel--action">
          <div>
            <strong>Thanh toán {vnd(order.totalAmount)}</strong>
            <p className="field__hint">
              {left ? `Tác phẩm được giữ thêm ${left}` : 'Đã hết thời gian giữ hàng'}
              {pay.mode === 'mock' && ' · Chế độ thanh toán thử (chưa cấu hình cổng thanh toán)'}
            </p>
          </div>
          <div className="pay-panel__actions">
            {pay.checkoutUrl &&
              (pay.mode === 'mock' ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={!left}
                  onClick={() => navigate(`/payments/mock/${order.id}`)}
                >
                  Thanh toán ngay
                </button>
              ) : (
                <a className="btn btn--primary" href={pay.checkoutUrl} aria-disabled={!left}>
                  {GATEWAY_LABEL[pay.mode] ?? 'Thanh toán ngay'}
                </a>
              ))}
            {pay.mode === 'payos' && (
              <button
                type="button"
                className="btn btn--outline"
                disabled={busy}
                onClick={() => void act(() => ordersApi.refreshPayment(order.id))}
              >
                Tôi đã thanh toán
              </button>
            )}
            <button
              type="button"
              className="btn-link"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Hủy đơn này? Tác phẩm sẽ được mở bán lại.'))
                  void act(() => ordersApi.cancel(order.id));
              }}
            >
              Hủy đơn
            </button>
          </div>
        </div>
      )}

      {order.stage === 'cancelled' && (
        <p className="alert alert--error">
          Đơn đã hủy{order.cancelReason ? `: ${order.cancelReason}` : ''}.{' '}
          <Link to="/home">Tiếp tục khám phá</Link>
        </p>
      )}
      {order.stage === 'paid' && (
        <p className="alert alert--success">
          Đã thanh toán lúc {formatDateTime(order.paidAt!)}. Nghệ sĩ đang chuẩn bị gửi hàng.
        </p>
      )}
      {order.stage === 'completed' && (
        <p className="alert alert--success">Đơn đã hoàn tất. Cảm ơn bạn đã ủng hộ nghệ sĩ!</p>
      )}
      {refund?.status === 'pending' && (
        <p className="alert alert--info" role="status">
          Đã gửi yêu cầu hủy đơn và hoàn {vnd(refund.amount)} lúc {formatDateTime(refund.createdAt)}
          . Artium sẽ chuyển khoản về tài khoản của bạn trong 1–3 ngày làm việc.
        </p>
      )}
      {refund?.status === 'completed' && (
        <p className="alert alert--success">
          Đã hoàn {vnd(refund.amount)}
          {refund.processedAt && ` lúc ${formatDateTime(refund.processedAt)}`}
          {refund.bankTransferRef && ` · Mã giao dịch ${refund.bankTransferRef}`}.
        </p>
      )}
      {refund?.status === 'rejected' && (
        <p className="alert alert--error">
          Yêu cầu hoàn tiền bị từ chối
          {refund.rejectionReason ? `: ${refund.rejectionReason}` : ''}.
        </p>
      )}
      {canRefund && (
        <p className="refund-cta">
          Đổi ý? Bạn có thể hủy đơn và nhận lại tiền khi nghệ sĩ chưa gửi hàng.{' '}
          <button type="button" className="btn-link" onClick={() => setRefunding(true)}>
            Hủy đơn và hoàn tiền
          </button>
        </p>
      )}
      {refunding && (
        <RefundDialog
          order={order}
          onClose={() => setRefunding(false)}
          onDone={(o) => {
            setRefunding(false);
            setOrder(o);
          }}
        />
      )}

      <div className="checkout-layout">
        <div className="checkout-layout__main">
          {order.sellerOrders.map((s) => (
            <section key={s.id} className="order-card">
              <div className="order-card__head">
                <h2 className="order-card__seller">{s.seller.displayName}</h2>
                {order.stage !== 'reserving' &&
                  order.stage !== 'awaiting_payment' &&
                  order.stage !== 'cancelled' && (
                    <span className="status-pill" data-status={s.status}>
                      {SELLER_ORDER_LABEL[s.status]}
                    </span>
                  )}
              </div>
              <ul className="line-list">
                {s.items.map((i) => (
                  <li key={i.artworkId} className="line">
                    <Link to={`/artworks/${i.artworkId}`} className="line__thumb">
                      {i.imageUrl ? <img src={i.imageUrl} alt="" /> : <span />}
                    </Link>
                    <div className="line__body">
                      <Link to={`/artworks/${i.artworkId}`} className="line__title">
                        {i.title}
                      </Link>
                      <span className="line__price">
                        {vnd(i.unitPrice)}
                        {i.quantity > 1 && ` × ${i.quantity}`}
                      </span>
                    </div>
                    <span className="line__total">{vnd(i.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              {s.status === 'shipped' && (
                <div className="ship-info">
                  <span>
                    Đang giao bởi <strong>{s.carrier}</strong> · Mã vận đơn{' '}
                    <strong>{s.trackingNumber}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    disabled={busy}
                    onClick={() => void act(() => sellerOrdersApi.deliver(s.id))}
                  >
                    Đã nhận hàng
                  </button>
                </div>
              )}
              {s.status === 'delivered' && s.deliveredAt && (
                <p className="field__hint">Đã giao {formatDateTime(s.deliveredAt)}</p>
              )}
            </section>
          ))}
        </div>

        <aside className="summary-card">
          <h2>Giao tới</h2>
          <p>
            <strong>{order.shippingAddress.fullName}</strong> · {order.shippingAddress.phone}
            <br />
            {addressText(order.shippingAddress)}
          </p>
          {order.buyerNote && <p className="field__hint">Ghi chú: {order.buyerNote}</p>}
          <dl>
            <div>
              <dt>Tạm tính</dt>
              <dd>{vnd(order.subtotalAmount)}</dd>
            </div>
            <div>
              <dt>Vận chuyển</dt>
              <dd>{order.shippingAmount ? vnd(order.shippingAmount) : 'Miễn phí'}</dd>
            </div>
            {order.discountAmount > 0 && (
              <div className="summary-card__discount">
                <dt>Giảm giá{order.promotionCode && ` (${order.promotionCode})`}</dt>
                <dd>−{vnd(order.discountAmount)}</dd>
              </div>
            )}
            <div className="summary-card__total">
              <dt>Tổng</dt>
              <dd>{vnd(order.totalAmount)}</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}

/** Hủy đơn đã thanh toán: lý do + tài khoản nhận tiền hoàn (Artium chuyển khoản thủ công). */
function RefundDialog({
  order,
  onClose,
  onDone,
}: {
  order: Order;
  onClose: () => void;
  onDone: (o: Order) => void;
}) {
  const [reason, setReason] = useState('');
  const [account, setAccount] = useState<BankAccount>({
    bankName: '',
    accountNumber: '',
    accountName: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof BankAccount) => (e: { target: { value: string } }) =>
    setAccount((a) => ({ ...a, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) return setError('Vui lòng cho biết lý do (ít nhất 5 ký tự)');
    setBusy(true);
    setError(null);
    try {
      onDone(await ordersApi.requestRefund(order.id, { reason: reason.trim(), account }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không gửi được yêu cầu');
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Hủy đơn ${order.orderNumber} và hoàn tiền`} onClose={onClose}>
      <form className="dialog-form" onSubmit={(e) => void submit(e)} noValidate>
        <p className="field__hint">
          Số tiền hoàn: <strong>{vnd(order.totalAmount)}</strong>. Nghệ sĩ sẽ tạm dừng gửi hàng
          trong lúc Artium xử lý yêu cầu.
        </p>
        <label className="field">
          <span className="field__label">Lý do</span>
          <textarea
            className="input"
            rows={2}
            maxLength={255}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            autoFocus
          />
        </label>
        <label className="field">
          <span className="field__label">Ngân hàng nhận tiền</span>
          <input
            className="input"
            placeholder="VD: Vietcombank"
            value={account.bankName}
            onChange={set('bankName')}
          />
        </label>
        <label className="field">
          <span className="field__label">Số tài khoản</span>
          <input
            className="input"
            inputMode="numeric"
            value={account.accountNumber}
            onChange={set('accountNumber')}
          />
        </label>
        <label className="field">
          <span className="field__label">Tên chủ tài khoản</span>
          <input
            className="input"
            value={account.accountName}
            onChange={set('accountName')}
            style={{ textTransform: 'uppercase' }}
          />
        </label>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
        <div className="modal__footer-actions">
          <button type="button" className="btn btn--outline" onClick={onClose}>
            Đóng
          </button>
          <button type="submit" className="btn btn--danger" disabled={busy}>
            {busy ? 'Đang gửi…' : 'Gửi yêu cầu hoàn tiền'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
