import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { ordersApi, paymentsApi } from './commerce-api';
import { countdown, vnd } from './labels';
import type { Order } from './types';

/**
 * Trang thanh toán GIẢ LẬP (khi server chưa có khóa PayOS / VNPay): thay cho trang của cổng thanh toán để demo trọn luồng.
 * Không có tiền thật nào được chuyển.
 */
export function MockPaymentPage() {
  const { orderId = '' } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const ctrl = new AbortController();
    ordersApi.get(orderId, ctrl.signal).then(setOrder, (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được đơn hàng');
    });
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      ctrl.abort();
      clearInterval(t);
    };
  }, [orderId]);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      await paymentsApi.mockPay(orderId);
      navigate(`/orders/${orderId}`, { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không thanh toán được');
      setBusy(false);
    }
  }

  const left = order?.payment ? countdown(order.payment.expiresAt, now) : null;
  const payable = order?.stage === 'awaiting_payment' && order.payment?.mode === 'mock';

  return (
    <div className="mock-pay">
      <div className="mock-pay__card">
        <p className="mock-pay__badge">Thanh toán thử nghiệm</p>
        {!order ? (
          error ? (
            <p className="alert alert--error">{error}</p>
          ) : (
            <span className="spinner" aria-hidden="true" />
          )
        ) : (
          <>
            <h1>{vnd(order.totalAmount)}</h1>
            <p className="field__hint">Đơn {order.orderNumber}</p>
            <div className="mock-pay__qr" aria-hidden="true">
              <span>QR</span>
            </div>
            <p className="field__hint">
              Server chưa cấu hình cổng thanh toán (PayOS / VNPay) nên đây là trang giả lập. Bấm nút
              dưới đây để coi như đã thanh toán thành công.
            </p>
            {payable && left && <p className="field__hint">Còn {left} để thanh toán</p>}
            {error && (
              <p className="alert alert--error" role="alert">
                {error}
              </p>
            )}
            {payable ? (
              <button
                type="button"
                className="btn btn--primary btn--block"
                disabled={busy || !left}
                onClick={() => void pay()}
              >
                {busy ? 'Đang xử lý…' : 'Đã thanh toán'}
              </button>
            ) : (
              <p className="alert alert--info">Đơn này không còn chờ thanh toán.</p>
            )}
            <Link to={`/orders/${orderId}`} className="btn btn--outline btn--block">
              Quay lại đơn hàng
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
