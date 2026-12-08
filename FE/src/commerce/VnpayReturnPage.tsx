import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { paymentsApi } from './commerce-api';

/** Thông báo kết quả thanh toán, chuyển sang trang chi tiết đơn qua state của router. */
export interface PaymentNotice {
  ok: boolean;
  text: string;
}

/**
 * VNPay chuyển người mua về đây (vnp_ReturnUrl) kèm các tham số vnp_* đã ký.
 * Gửi nguyên tham số lên server để kiểm chữ ký và ghi nhận kết quả, rồi mở trang đơn hàng
 * (hoặc trang hóa đơn nếu đó là thanh toán hóa đơn).
 */
export function VnpayReturnPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const vnp: Record<string, string> = {};
    params.forEach((value, key) => {
      if (key.startsWith('vnp_')) vnp[key] = value;
    });
    paymentsApi.vnpayReturn(vnp).then(
      (r) => {
        const notice: PaymentNotice = { ok: r.success, text: r.message };
        const to = r.invoiceId ? `/invoices/${r.invoiceId}` : `/orders/${r.orderId}`;
        navigate(to, { replace: true, state: { paymentNotice: notice } });
      },
      (e: unknown) =>
        setError(e instanceof ApiError ? e.message : 'Không xác nhận được kết quả thanh toán'),
    );
    // chỉ chạy một lần khi VNPay chuyển về
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mock-pay">
      <div className="mock-pay__card">
        <p className="mock-pay__badge">VNPay</p>
        {error ? (
          <>
            <p className="alert alert--error" role="alert">
              {error}
            </p>
            <Link to="/orders" className="btn btn--outline btn--block">
              Xem đơn mua
            </Link>
          </>
        ) : (
          <div role="status">
            <span className="spinner" aria-hidden="true" />
            <p className="field__hint">Đang xác nhận kết quả thanh toán…</p>
          </div>
        )}
      </div>
    </div>
  );
}
