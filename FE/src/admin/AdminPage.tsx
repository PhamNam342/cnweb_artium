import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { adminApi } from '../commerce/commerce-api';
import { formatDateTime, PAYOUT_LABEL, REFUND_LABEL, vnd } from '../commerce/labels';
import { PromotionsPage } from '../commerce/PromotionsPage';
import type {
  AdminRefund,
  Payout,
  PayoutStatus,
  RefundAttention,
  RefundStatus,
} from '../commerce/types';
import { Dialog } from '../components/Dialog';
import { ApiError } from '../lib/api';
import { AppLayout } from '../studio/StudioLayout';
import { PageHead, Tabs } from '../crm/ui';
import { ModerationTab } from './ModerationTab';
import { OverviewTab } from './OverviewTab';
import { UsersTab } from './UsersTab';
import { VerificationsTab } from './VerificationsTab';

type Tab =
  'overview' | 'users' | 'verifications' | 'moderation' | 'refunds' | 'payouts' | 'promotions';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'users', label: 'Người dùng' },
  { id: 'verifications', label: 'Xác minh nghệ sĩ' },
  { id: 'moderation', label: 'Kiểm duyệt' },
  { id: 'refunds', label: 'Hoàn tiền' },
  { id: 'payouts', label: 'Chi trả nghệ sĩ' },
  { id: 'promotions', label: 'Mã giảm giá sàn' },
];

/** Chỉ tài khoản admin. */
export function RequireAdmin({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role === 'admin') return <>{children}</>;
  return (
    <AppLayout>
      <div className="empty">
        <p className="empty__title">Trang dành cho quản trị viên.</p>
        <Link to="/home" className="btn btn--outline">
          Về trang Khám phá
        </Link>
      </div>
    </AppLayout>
  );
}

/**
 * Trang quản trị: tổng quan số liệu, người dùng, xác minh nghệ sĩ, kiểm duyệt nội dung,
 * hoàn tiền, chi trả cho nghệ sĩ, mã giảm giá của sàn. Mục đang mở lưu ở ?tab=.
 */
export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'overview') as Tab;
  const go = (t: string) => setParams({ tab: t }, { replace: false });
  return (
    <div className="crm-page admin-page">
      <PageHead title="Quản trị" />
      <div className="admin-nav">
        <Tabs<Tab> label="Mục quản trị" value={tab} tabs={TABS} onChange={go} />
      </div>
      {tab === 'overview' && <OverviewTab go={go} />}
      {tab === 'users' && <UsersTab />}
      {tab === 'verifications' && <VerificationsTab />}
      {tab === 'moderation' && <ModerationTab />}
      {tab === 'refunds' && (
        <>
          <p className="ev-hint">
            Cổng thanh toán không tự hoàn tiền: chuyển khoản trong app ngân hàng rồi ghi nhận mã
            giao dịch tại đây.
          </p>
          <RefundsAdmin />
        </>
      )}
      {tab === 'payouts' && <PayoutsAdmin />}
      {tab === 'promotions' && <PromotionsPage platform />}
    </div>
  );
}

type Action =
  | { kind: 'complete-refund'; refund: AdminRefund }
  | { kind: 'reject-refund'; refund: AdminRefund }
  | { kind: 'payout-paid'; payout: Payout }
  | { kind: 'payout-failed'; payout: Payout };

function RefundsAdmin() {
  const [status, setStatus] = useState<RefundStatus>('pending');
  const [items, setItems] = useState<AdminRefund[] | null>(null);
  const [attention, setAttention] = useState<RefundAttention[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const fail = (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được dữ liệu');
    };
    adminApi.refunds(status, ctrl.signal).then((p) => setItems(p.items), fail);
    adminApi.refundAttention(ctrl.signal).then(setAttention, fail);
    return () => ctrl.abort();
  }, [status, reload]);

  async function createFor(a: RefundAttention) {
    try {
      await adminApi.createRefund({
        ...(a.target.type === 'order' ? { orderId: a.target.id } : { invoiceId: a.target.id }),
        reason: a.note,
      });
      setStatus('pending');
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tạo được yêu cầu hoàn');
    }
  }

  return (
    <>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {attention.length > 0 && (
        <section className="order-card attention-card">
          <h2 className="order-card__seller">Tiền đã về nhưng đơn / hóa đơn đã hủy</h2>
          <ul className="earning-list">
            {attention.map((a) => (
              <li key={a.paymentId}>
                <span>
                  <strong>{a.target.number}</strong>
                  <small>
                    {a.note}
                    {a.paidAt && ` · ${formatDateTime(a.paidAt)}`}
                  </small>
                </span>
                <span>
                  {vnd(a.amount)}{' '}
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    onClick={() => void createFor(a)}
                  >
                    Tạo yêu cầu hoàn
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="chip-row" role="group" aria-label="Lọc trạng thái hoàn tiền">
        {(['pending', 'completed', 'rejected'] as RefundStatus[]).map((s) => (
          <button
            key={s}
            type="button"
            className="chip"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
          >
            {REFUND_LABEL[s]}
          </button>
        ))}
      </div>
      {!items ? (
        <p className="field__hint">Đang tải…</p>
      ) : items.length === 0 ? (
        <div className="empty">
          <p className="empty__title">Không có yêu cầu nào.</p>
        </div>
      ) : (
        <ul className="order-list">
          {items.map((r) => (
            <li key={r.id} className="order-card">
              <div className="order-card__head">
                <div>
                  <h3 className="order-card__seller">
                    {r.target.type === 'order' ? 'Đơn' : 'Hóa đơn'} {r.target.number}
                  </h3>
                  <p className="field__hint">Yêu cầu lúc {formatDateTime(r.createdAt)}</p>
                </div>
                <strong>{vnd(r.amount)}</strong>
              </div>
              <p>
                <strong>Lý do:</strong> {r.reason}
              </p>
              {r.refundAccount ? (
                <p className="ship-to">
                  <strong>Chuyển về:</strong> {r.refundAccount.bankName} ·{' '}
                  {r.refundAccount.accountNumber} · {r.refundAccount.accountName}
                </p>
              ) : (
                <p className="field__hint">Chưa có tài khoản nhận — liên hệ người mua.</p>
              )}
              {r.status === 'pending' ? (
                <div className="pay-panel__actions">
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => setAction({ kind: 'complete-refund', refund: r })}
                  >
                    Đã chuyển khoản hoàn
                  </button>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    onClick={() => setAction({ kind: 'reject-refund', refund: r })}
                  >
                    Từ chối
                  </button>
                </div>
              ) : (
                <p className="field__hint">
                  {REFUND_LABEL[r.status]}
                  {r.processedAt && ` lúc ${formatDateTime(r.processedAt)}`}
                  {r.bankTransferRef && ` · Mã GD ${r.bankTransferRef}`}
                  {r.rejectionReason && ` · ${r.rejectionReason}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {action && (
        <ActionDialog
          action={action}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            setReload((n) => n + 1);
          }}
        />
      )}
    </>
  );
}

function PayoutsAdmin() {
  const [status, setStatus] = useState<PayoutStatus>('pending');
  const [items, setItems] = useState<Payout[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    adminApi.payouts(status, ctrl.signal).then(
      (p) => setItems(p.items),
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được dữ liệu');
      },
    );
    return () => ctrl.abort();
  }, [status, reload]);

  async function processing(p: Payout) {
    try {
      await adminApi.payoutProcessing(p.id);
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không cập nhật được');
    }
  }

  return (
    <>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="chip-row" role="group" aria-label="Lọc trạng thái chi trả">
        {(['pending', 'processing', 'paid', 'failed'] as PayoutStatus[]).map((s) => (
          <button
            key={s}
            type="button"
            className="chip"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
          >
            {PAYOUT_LABEL[s]}
          </button>
        ))}
      </div>
      {!items ? (
        <p className="field__hint">Đang tải…</p>
      ) : items.length === 0 ? (
        <div className="empty">
          <p className="empty__title">Không có đợt chi trả nào.</p>
        </div>
      ) : (
        <ul className="order-list">
          {items.map((p) => (
            <li key={p.id} className="order-card">
              <div className="order-card__head">
                <div>
                  <h3 className="order-card__seller">{p.seller.displayName}</h3>
                  <p className="field__hint">Yêu cầu lúc {formatDateTime(p.createdAt)}</p>
                </div>
                <strong>{vnd(p.amount)}</strong>
              </div>
              {p.account && (
                <p className="ship-to">
                  <strong>Chuyển tới:</strong> {p.account.bankName} · {p.account.accountNumber} ·{' '}
                  {p.account.accountName}
                  {p.account.isVerified ? ' · đã xác minh' : ' · chưa xác minh'}
                </p>
              )}
              <p className="field__hint">Gồm: {p.items.map((i) => i.number).join(', ')}</p>
              {p.status === 'pending' || p.status === 'processing' ? (
                <div className="pay-panel__actions">
                  {p.status === 'pending' && (
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => void processing(p)}
                    >
                      Đang chuyển
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => setAction({ kind: 'payout-paid', payout: p })}
                  >
                    Đã chuyển
                  </button>
                  <button
                    type="button"
                    className="btn btn--outline btn--sm"
                    onClick={() => setAction({ kind: 'payout-failed', payout: p })}
                  >
                    Chuyển lỗi
                  </button>
                </div>
              ) : (
                <p className="field__hint">
                  {PAYOUT_LABEL[p.status]}
                  {p.transferReference && ` · Mã GD ${p.transferReference}`}
                  {p.failureReason && ` · ${p.failureReason}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {action && (
        <ActionDialog
          action={action}
          onClose={() => setAction(null)}
          onDone={() => {
            setAction(null);
            setReload((n) => n + 1);
          }}
        />
      )}
    </>
  );
}

const ACTION_TEXT: Record<Action['kind'], { title: string; label: string; submit: string }> = {
  'complete-refund': {
    title: 'Ghi nhận đã hoàn tiền',
    label: 'Mã giao dịch chuyển khoản',
    submit: 'Xác nhận đã hoàn',
  },
  'reject-refund': { title: 'Từ chối hoàn tiền', label: 'Lý do từ chối', submit: 'Từ chối' },
  'payout-paid': {
    title: 'Ghi nhận đã chuyển tiền',
    label: 'Mã giao dịch chuyển khoản',
    submit: 'Xác nhận đã chuyển',
  },
  'payout-failed': { title: 'Chuyển tiền lỗi', label: 'Lý do', submit: 'Lưu' },
};

function ActionDialog({
  action,
  onClose,
  onDone,
}: {
  action: Action;
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = ACTION_TEXT[action.kind];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const v = text.trim();
      if (action.kind === 'complete-refund') await adminApi.completeRefund(action.refund.id, v);
      else if (action.kind === 'reject-refund') await adminApi.rejectRefund(action.refund.id, v);
      else if (action.kind === 'payout-paid') await adminApi.payoutPaid(action.payout.id, v);
      else await adminApi.payoutFailed(action.payout.id, v);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được');
      setBusy(false);
    }
  }

  const amount = 'refund' in action ? action.refund.amount : action.payout.amount;
  return (
    <Dialog title={t.title} onClose={onClose}>
      <form className="dialog-form" onSubmit={(e) => void submit(e)} noValidate>
        <p className="field__hint">
          Số tiền: <strong>{vnd(amount)}</strong>
        </p>
        <label className="field">
          <span className="field__label">{t.label}</span>
          <input
            className="input"
            maxLength={action.kind.endsWith('failed') || action.kind === 'reject-refund' ? 255 : 64}
            value={text}
            onChange={(e) => setText(e.target.value)}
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
          <button type="submit" className="btn btn--primary" disabled={busy || !text.trim()}>
            {busy ? 'Đang lưu…' : t.submit}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
