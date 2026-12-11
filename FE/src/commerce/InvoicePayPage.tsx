import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import { BUYER_ONLY_NOTE, canBuy } from '../lib/roles';
import { invoicesApi } from './commerce-api';
import { InvoiceSheet } from './InvoicesPage';
import { formatDateTime, INVOICE_LABEL, vnd } from './labels';
import type { PublicInvoice } from './types';
import type { PaymentNotice } from './VnpayReturnPage';

/**
 * Khách mở link hóa đơn nghệ sĩ gửi: xem chi tiết và thanh toán qua cổng (PayOS / VNPay / giả lập).
 * Quay về từ PayOS (?payment=return|cancel) thì hỏi lại trạng thái; từ VNPay thì có state.paymentNotice.
 */
export function InvoicePayPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const notice = (useLocation().state as { paymentNotice?: PaymentNotice } | null)?.paymentNotice;
  const [inv, setInv] = useState<PublicInvoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    const fail = (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được hóa đơn');
    };
    if (params.get('payment')) {
      invoicesApi
        .refreshPayment(id)
        .then(setInv, () => invoicesApi.view(id, ctrl.signal).then(setInv, fail))
        .finally(() => setParams({}, { replace: true }));
    } else {
      invoicesApi.view(id, ctrl.signal).then(setInv, fail);
    }
    return () => ctrl.abort();
    // chỉ chạy khi đổi hóa đơn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const res = await invoicesApi.pay(id);
      const url = res.payment?.checkoutUrl;
      if (!url) throw new Error();
      if (res.payment?.mode === 'mock') navigate(`/payments/mock/invoice/${id}`);
      else window.location.assign(url);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tạo được link thanh toán');
      setBusy(false);
    }
  }

  if (!inv) {
    return error ? (
      <div className="commerce-page">
        <p className="alert alert--error">{error}</p>
      </div>
    ) : (
      <div className="page-center" style={{ minHeight: 240 }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="commerce-page invoice-pay">
      <header className="page-head">
        <div>
          <p className="field__hint">
            Hóa đơn từ{' '}
            {inv.seller.slug ? (
              <Link to={`/artists/${inv.seller.slug}`}>{inv.seller.displayName}</Link>
            ) : (
              inv.seller.displayName
            )}
          </p>
          <h1 className="page-head__title">Hóa đơn {inv.invoiceNumber}</h1>
          <p className="page-head__desc">Gửi tới {inv.customerName}</p>
        </div>
        <span className="status-pill" data-status={inv.status}>
          {INVOICE_LABEL[inv.status]}
        </span>
      </header>
      {notice && !notice.ok && inv.status === 'sent' && (
        <p className="alert alert--error" role="alert">
          {notice.text}
        </p>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {inv.status === 'sent' && (
        <div className="pay-panel pay-panel--action">
          <div>
            <strong>Thanh toán {vnd(inv.totalAmount)}</strong>
            <p className="field__hint">Thanh toán an toàn qua cổng thanh toán của Artium.</p>
          </div>
          {canBuy(user) ? (
            <div className="pay-panel__actions">
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => void pay()}
              >
                {busy ? 'Đang mở cổng thanh toán…' : 'Thanh toán ngay'}
              </button>
            </div>
          ) : (
            <p className="field__hint" role="note">
              {BUYER_ONLY_NOTE}
            </p>
          )}
        </div>
      )}
      {inv.status === 'paid' && (
        <p className="alert alert--success">
          Đã thanh toán{inv.paidAt && ` lúc ${formatDateTime(inv.paidAt)}`}. Cảm ơn bạn!
        </p>
      )}
      {inv.status === 'cancelled' && (
        <p className="alert alert--error">Hóa đơn đã bị nghệ sĩ hủy.</p>
      )}
      <InvoiceSheet inv={inv} />
    </div>
  );
}
