import { useEffect, useState, type FormEvent } from 'react';
import { Dialog } from '../components/Dialog';
import { ApiError } from '../lib/api';
import { payoutsApi } from './commerce-api';
import { formatDate, formatDateTime, PAYOUT_LABEL, vnd } from './labels';
import type { EarningItem, Payout, PayoutAccount, PayoutSummary } from './types';

/** Một số ngân hàng phổ biến (mã BIN theo VietQR). */
const BANKS: { bin: string; name: string }[] = [
  { bin: '970436', name: 'Vietcombank' },
  { bin: '970415', name: 'VietinBank' },
  { bin: '970418', name: 'BIDV' },
  { bin: '970405', name: 'Agribank' },
  { bin: '970407', name: 'Techcombank' },
  { bin: '970422', name: 'MB Bank' },
  { bin: '970416', name: 'ACB' },
  { bin: '970432', name: 'VPBank' },
  { bin: '970423', name: 'TPBank' },
  { bin: '970403', name: 'Sacombank' },
  { bin: '970448', name: 'OCB' },
  { bin: '970441', name: 'VIB' },
];

/**
 * Doanh thu của nghệ sĩ: số dư rút được (đơn đã giao đủ số ngày chờ, hóa đơn đã trả),
 * đang chờ, tài khoản nhận tiền, lịch sử rút tiền.
 */
export function PayoutsPage() {
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [history, setHistory] = useState<Payout[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const fail = (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được doanh thu');
    };
    payoutsApi.summary(ctrl.signal).then(setSummary, fail);
    payoutsApi.list(1, ctrl.signal).then((p) => setHistory(p.items), fail);
    return () => ctrl.abort();
  }, [reload]);

  async function withdraw() {
    if (!summary) return;
    if (!window.confirm(`Rút ${vnd(summary.available.amount)} về tài khoản đã đăng ký?`)) return;
    setBusy(true);
    setError(null);
    try {
      await payoutsApi.request();
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không gửi được yêu cầu rút tiền');
    } finally {
      setBusy(false);
    }
  }

  if (!summary) {
    return error ? (
      <p className="alert alert--error">{error}</p>
    ) : (
      <div className="page-center" style={{ minHeight: 240 }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  const canWithdraw =
    Boolean(summary.account) && summary.available.amount >= summary.minAmount && !busy;

  return (
    <div className="commerce-page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Doanh thu</h1>
          <p className="page-head__desc">
            Tiền đơn bán được rút sau khi giao thành công {summary.holdDays} ngày (hóa đơn: sau khi
            khách trả). Đã trừ phí sàn {summary.feePercent}%.
          </p>
        </div>
      </header>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}

      <div className="stat-grid">
        <div className="stat-card stat-card--main">
          <span>Rút được</span>
          <strong>{vnd(summary.available.amount)}</strong>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={!canWithdraw}
            onClick={() => void withdraw()}
          >
            Rút tiền
          </button>
          {!summary.account ? (
            <small>Thêm tài khoản nhận tiền để rút</small>
          ) : (
            summary.available.amount > 0 &&
            summary.available.amount < summary.minAmount && (
              <small>Tối thiểu {vnd(summary.minAmount)} mỗi lần rút</small>
            )
          )}
        </div>
        <div className="stat-card">
          <span>Đang chờ</span>
          <strong>{vnd(summary.onHold.amount)}</strong>
          <small>Đơn đang giao hoặc chưa đủ ngày chờ</small>
        </div>
        <div className="stat-card">
          <span>Đang chuyển</span>
          <strong>{vnd(summary.inProgressAmount)}</strong>
          <small>Đã yêu cầu, Artium đang chuyển khoản</small>
        </div>
        <div className="stat-card">
          <span>Đã nhận</span>
          <strong>{vnd(summary.paidOutAmount)}</strong>
        </div>
      </div>

      <section className="order-card">
        <div className="order-card__head">
          <h2 className="order-card__seller">Tài khoản nhận tiền</h2>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={() => setEditing(true)}
          >
            {summary.account ? 'Đổi tài khoản' : 'Thêm tài khoản'}
          </button>
        </div>
        {summary.account ? (
          <p>
            <strong>{summary.account.bankName}</strong> · {summary.account.accountNumber} ·{' '}
            {summary.account.accountName}{' '}
            {summary.account.isVerified && (
              <span className="status-pill" data-status="paid">
                Đã xác minh
              </span>
            )}
          </p>
        ) : (
          <p className="field__hint">Thêm tài khoản ngân hàng để rút tiền.</p>
        )}
      </section>

      <div className="two-col">
        <EarningList title="Rút được" items={summary.available.items} empty="Chưa có khoản nào." />
        <EarningList
          title="Đang chờ"
          items={summary.onHold.items}
          empty="Không có khoản nào đang chờ."
          hold
        />
      </div>

      <section className="order-card">
        <h2 className="order-card__seller">Lịch sử rút tiền</h2>
        {history.length === 0 ? (
          <p className="field__hint">Chưa có lần rút nào.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ngày yêu cầu</th>
                  <th>Số tiền</th>
                  <th>Gồm</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {history.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDateTime(p.createdAt)}</td>
                    <td>{vnd(p.amount)}</td>
                    <td>{p.items.map((i) => i.number).join(', ')}</td>
                    <td>
                      <span className="status-pill" data-status={p.status}>
                        {PAYOUT_LABEL[p.status]}
                      </span>
                      {p.transferReference && (
                        <small className="cell-sub">Mã GD {p.transferReference}</small>
                      )}
                      {p.failureReason && <small className="cell-sub">{p.failureReason}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <AccountDialog
          initial={summary.account}
          onClose={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

function EarningList({
  title,
  items,
  empty,
  hold = false,
}: {
  title: string;
  items: EarningItem[];
  empty: string;
  hold?: boolean;
}) {
  return (
    <section className="order-card">
      <h2 className="order-card__seller">{title}</h2>
      {items.length === 0 ? (
        <p className="field__hint">{empty}</p>
      ) : (
        <ul className="earning-list">
          {items.map((i) => (
            <li key={i.id}>
              <span>
                <strong>{i.number}</strong>
                <small>
                  {i.source === 'invoice' ? 'Hóa đơn' : 'Đơn bán'} ·{' '}
                  {!i.settledAt
                    ? 'đang giao'
                    : hold && i.availableAt
                      ? `rút được từ ${formatDate(i.availableAt)}`
                      : `${i.source === 'invoice' ? 'trả' : 'giao'} ${formatDate(i.settledAt)}`}
                </small>
              </span>
              <span>{vnd(i.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AccountDialog({
  initial,
  onClose,
  onDone,
}: {
  initial: PayoutAccount | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [bin, setBin] = useState(initial?.bankBin ?? BANKS[0].bin);
  const [number, setNumber] = useState(initial?.accountNumber ?? '');
  const [name, setName] = useState(initial?.accountName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const bank = BANKS.find((b) => b.bin === bin);
    setBusy(true);
    setError(null);
    try {
      await payoutsApi.saveAccount({
        bankBin: bin,
        bankName: bank?.name ?? initial?.bankName ?? bin,
        accountNumber: number,
        accountName: name,
      });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được tài khoản');
      setBusy(false);
    }
  }

  return (
    <Dialog title="Tài khoản nhận tiền" onClose={onClose}>
      <form className="dialog-form" onSubmit={(e) => void submit(e)} noValidate>
        <label className="field">
          <span className="field__label">Ngân hàng</span>
          <select className="input" value={bin} onChange={(e) => setBin(e.target.value)}>
            {BANKS.map((b) => (
              <option key={b.bin} value={b.bin}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Số tài khoản</span>
          <input
            className="input"
            inputMode="numeric"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            autoFocus
          />
        </label>
        <label className="field">
          <span className="field__label">Tên chủ tài khoản</span>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ textTransform: 'uppercase' }}
          />
          <span className="field__hint">Đúng như trên thẻ / app ngân hàng, không dấu.</span>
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
            {busy ? 'Đang lưu…' : 'Lưu'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
