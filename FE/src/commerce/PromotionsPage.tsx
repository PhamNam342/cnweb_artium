import { useEffect, useState, type FormEvent } from 'react';
import { Dialog } from '../components/Dialog';
import { ApiError } from '../lib/api';
import { promotionsApi } from './commerce-api';
import { discountText, formatDate, vnd } from './labels';
import { MoneyInput } from './MoneyInput';
import type { DiscountType, Promotion, PromotionInput } from './types';

/**
 * Mã giảm giá. Nghệ sĩ: mã cho tác phẩm của mình (nghệ sĩ chịu phần giảm).
 * Admin (platform): mã sàn áp cho cả đơn (sàn chịu).
 */
export function PromotionsPage({ platform = false }: { platform?: boolean }) {
  const [items, setItems] = useState<Promotion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    promotionsApi.list({}, ctrl.signal).then(
      (p) => setItems(p.items),
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được mã giảm giá');
      },
    );
    return () => ctrl.abort();
  }, [reload]);

  async function toggle(p: Promotion) {
    try {
      const updated = await promotionsApi.update(p.id, { isActive: !p.isActive });
      setItems((list) => list?.map((x) => (x.id === p.id ? updated : x)) ?? null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không cập nhật được');
    }
  }

  return (
    <div className="commerce-page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{platform ? 'Mã giảm giá của sàn' : 'Mã giảm giá'}</h1>
          <p className="page-head__desc">
            {platform
              ? 'Áp dụng cho cả đơn hàng; sàn chịu phần giảm, nghệ sĩ vẫn nhận đủ.'
              : 'Mã chỉ giảm cho tác phẩm của bạn; số tiền giảm trừ vào phần bạn nhận.'}
          </p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
          Tạo mã
        </button>
      </header>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {!items ? (
        <p className="field__hint">Đang tải…</p>
      ) : items.length === 0 ? (
        <div className="empty">
          <p className="empty__title">Chưa có mã giảm giá nào.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Mức giảm</th>
                <th>Điều kiện</th>
                <th>Thời hạn</th>
                <th>Đã dùng</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong className="code-chip">{p.code}</strong>
                    {p.description && <small className="cell-sub">{p.description}</small>}
                  </td>
                  <td>{discountText(p)}</td>
                  <td>
                    {p.minOrderAmount ? `Đơn từ ${vnd(p.minOrderAmount)}` : 'Mọi đơn'}
                    <small className="cell-sub">{p.maxUsesPerUser} lần / khách</small>
                  </td>
                  <td>
                    {formatDate(p.startsAt)} → {p.endsAt ? formatDate(p.endsAt) : 'không hạn'}
                  </td>
                  <td>
                    {p.usedCount}
                    {p.maxUses ? ` / ${p.maxUses}` : ''}
                  </td>
                  <td>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={p.isActive}
                        onChange={() => void toggle(p)}
                        aria-label={`${p.isActive ? 'Tắt' : 'Bật'} mã ${p.code}`}
                      />
                      <span>{p.isActive ? 'Đang bật' : 'Đã tắt'}</span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <PromotionDialog
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

function PromotionDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<DiscountType>('percent');
  const [percent, setPercent] = useState('10');
  const [fixed, setFixed] = useState<number | null>(50_000);
  const [maxDiscount, setMaxDiscount] = useState<number | null>(null);
  const [minOrder, setMinOrder] = useState<number | null>(null);
  const [endsAt, setEndsAt] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [perUser, setPerUser] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = type === 'percent' ? Number(percent) : (fixed ?? 0);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code))
      return setError('Mã gồm 3–32 ký tự: chữ in hoa, số, gạch ngang, gạch dưới');
    if (!value || value < 1 || (type === 'percent' && value > 100))
      return setError(type === 'percent' ? 'Phần trăm từ 1 đến 100' : 'Nhập số tiền giảm');
    const body: PromotionInput = {
      code,
      description: description.trim() || null,
      discountType: type,
      discountValue: value,
      minOrderAmount: minOrder ?? 0,
      maxDiscountAmount: type === 'percent' ? maxDiscount : null,
      endsAt: endsAt ? new Date(`${endsAt}T23:59:59`).toISOString() : null,
      maxUses: maxUses ? Number(maxUses) : null,
      maxUsesPerUser: Number(perUser) || 1,
    };
    setBusy(true);
    setError(null);
    try {
      await promotionsApi.create(body);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không tạo được mã');
      setBusy(false);
    }
  }

  return (
    <Dialog title="Tạo mã giảm giá" onClose={onClose} size="md">
      <form className="dialog-form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-grid">
          <label className="field">
            <span className="field__label">Mã</span>
            <input
              className="input"
              value={code}
              maxLength={32}
              placeholder="VD: TET2027"
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
              autoFocus
            />
          </label>
          <label className="field">
            <span className="field__label">Kiểu giảm</span>
            <select
              className="input"
              value={type}
              onChange={(e) => setType(e.target.value as DiscountType)}
            >
              <option value="percent">Theo phần trăm</option>
              <option value="fixed">Số tiền cố định</option>
            </select>
          </label>
          {type === 'percent' ? (
            <>
              <label className="field">
                <span className="field__label">Phần trăm giảm</span>
                <input
                  className="input"
                  inputMode="numeric"
                  value={percent}
                  onChange={(e) => setPercent(e.target.value.replace(/\D/g, '').slice(0, 3))}
                />
              </label>
              <div className="field">
                <span className="field__label">Giảm tối đa (không bắt buộc)</span>
                <MoneyInput value={maxDiscount} onChange={setMaxDiscount} ariaLabel="Giảm tối đa" />
              </div>
            </>
          ) : (
            <div className="field form-grid__wide">
              <span className="field__label">Số tiền giảm</span>
              <MoneyInput value={fixed} onChange={setFixed} ariaLabel="Số tiền giảm" />
            </div>
          )}
          <div className="field">
            <span className="field__label">Đơn tối thiểu</span>
            <MoneyInput value={minOrder} onChange={setMinOrder} ariaLabel="Đơn tối thiểu" />
          </div>
          <label className="field">
            <span className="field__label">Hết hạn (không bắt buộc)</span>
            <input
              className="input"
              type="date"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">Tổng lượt dùng (bỏ trống = không giới hạn)</span>
            <input
              className="input"
              inputMode="numeric"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <label className="field">
            <span className="field__label">Lượt dùng mỗi khách</span>
            <input
              className="input"
              inputMode="numeric"
              value={perUser}
              onChange={(e) => setPerUser(e.target.value.replace(/\D/g, '').slice(0, 2))}
            />
          </label>
          <label className="field form-grid__wide">
            <span className="field__label">Mô tả hiển thị cho khách (không bắt buộc)</span>
            <input
              className="input"
              maxLength={255}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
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
            {busy ? 'Đang tạo…' : 'Tạo mã'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
