import { useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../auth/auth-context';
import { api, ApiError } from '../lib/api';
import { CITY_SUGGESTIONS, INTEREST_OPTIONS } from '../lib/options';
import type { User } from '../lib/types';

type Errors = Partial<Record<'fullName' | 'phone' | 'city' | 'form', string>>;

/** Đúng quy tắc UpdateMeDto ở backend để báo lỗi ngay dưới ô. */
function validate(fullName: string, phone: string, city: string): Errors {
  const e: Errors = {};
  const name = fullName.trim();
  if (name.length < 2 || name.length > 255) e.fullName = 'Họ tên từ 2 đến 255 ký tự';
  const p = phone.replace(/[\s.-]/g, '');
  if (p && !/^(\+84|0)\d{9,10}$/.test(p)) e.phone = 'Số điện thoại không hợp lệ (VD: 0912 345 678)';
  if (city.trim().length > 100) e.city = 'Thành phố tối đa 100 ký tự';
  return e;
}

/**
 * "Thông tin tài khoản" ở trang Hồ sơ: xem các trường + nút "Chỉnh sửa" để sửa họ tên, số điện thoại,
 * thành phố (dùng cho tab "Gần bạn") và sở thích (PATCH /users/me).
 */
export function AccountInfoSection({ rows }: { rows: [string, ReactNode][] }) {
  const { user, updateUser } = useAuth();
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  if (!user) return null;

  function start(u: User) {
    setFullName(u.fullName);
    setPhone(u.phone ?? '');
    setCity(u.city ?? '');
    setInterests(u.interests);
    setErrors({});
    setSaved(false);
    setEditing(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = validate(fullName, phone, city);
    setErrors(next);
    if (Object.keys(next).length) {
      document.getElementById(`acc-${Object.keys(next)[0]}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const u = await api<User>('/users/me', {
        method: 'PATCH',
        body: { fullName: fullName.trim(), phone: phone.trim(), city: city.trim(), interests },
      });
      updateUser(u);
      setEditing(false);
      setSaved(true);
    } catch (x) {
      setErrors({ form: x instanceof ApiError ? x.message : 'Không lưu được, vui lòng thử lại' });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: keyof Errors) =>
    errors[k] ? (
      <span id={`acc-${k}-err`} className="field__error" role="alert">
        {errors[k]}
      </span>
    ) : null;

  return (
    <section className="form-card" aria-label="Thông tin tài khoản">
      <div className="security-row">
        <h2 className="form-card__title">Thông tin tài khoản</h2>
        {!editing && (
          <button type="button" className="btn btn--outline btn--sm" onClick={() => start(user)}>
            Chỉnh sửa
          </button>
        )}
      </div>
      {saved && !editing && (
        <p className="alert alert--success" role="status">
          Đã lưu thông tin tài khoản.
        </p>
      )}

      {!editing ? (
        <dl className="facts">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <form className="wizard__stack" onSubmit={(e) => void submit(e)} noValidate>
          <div className="form-grid">
            <div className="field">
              <label className="field__label" htmlFor="acc-fullName">
                Họ và tên
              </label>
              <input
                id="acc-fullName"
                className="input"
                autoComplete="name"
                maxLength={255}
                value={fullName}
                aria-invalid={errors.fullName ? true : undefined}
                aria-describedby={errors.fullName ? 'acc-fullName-err' : undefined}
                onChange={(e) => {
                  setFullName(e.target.value);
                  setErrors((x) => ({ ...x, fullName: undefined }));
                }}
              />
              {err('fullName')}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="acc-phone">
                Số điện thoại
              </label>
              <input
                id="acc-phone"
                className="input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0912 345 678"
                value={phone}
                aria-invalid={errors.phone ? true : undefined}
                aria-describedby={errors.phone ? 'acc-phone-err' : undefined}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setErrors((x) => ({ ...x, phone: undefined }));
                }}
              />
              {err('phone')}
            </div>
            <div className="field form-grid__wide">
              <label className="field__label" htmlFor="acc-city">
                Thành phố
              </label>
              <input
                id="acc-city"
                className="input"
                list="acc-city-list"
                maxLength={100}
                placeholder="VD: Hà Nội"
                value={city}
                aria-invalid={errors.city ? true : undefined}
                onChange={(e) => {
                  setCity(e.target.value);
                  setErrors((x) => ({ ...x, city: undefined }));
                }}
              />
              <span className="field__hint">Dùng để gợi ý nghệ sĩ ở tab “Gần bạn”.</span>
              {err('city')}
            </div>
          </div>
          <datalist id="acc-city-list">
            {CITY_SUGGESTIONS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="field__label" style={{ padding: 0, marginBottom: 10 }}>
              Sở thích <small>({interests.length} đã chọn)</small>
            </legend>
            <div className="chips">
              {INTEREST_OPTIONS.map((o) => {
                const on = interests.includes(o.slug);
                return (
                  <button
                    key={o.slug}
                    type="button"
                    className="chip"
                    aria-pressed={on}
                    onClick={() =>
                      setInterests((cur) =>
                        on ? cur.filter((x) => x !== o.slug) : [...cur, o.slug],
                      )
                    }
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {errors.form && (
            <p className="alert alert--error" role="alert">
              {errors.form}
            </p>
          )}
          <div className="modal__footer-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn--outline" onClick={() => setEditing(false)}>
              Hủy
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
