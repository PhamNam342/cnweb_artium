import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import type { BuyNowState } from './BuyBox';
import { refreshCartCount } from './cart-store';
import { cartApi, ordersApi, promotionsApi } from './commerce-api';
import { vnd } from './labels';
import type { Cart, PromotionPreview, ShippingAddress } from './types';

const ADDRESS_KEY = 'artium.shippingAddress';

function savedAddress(): Partial<ShippingAddress> {
  try {
    return JSON.parse(localStorage.getItem(ADDRESS_KEY) ?? '{}') as Partial<ShippingAddress>;
  } catch {
    return {};
  }
}

interface Line {
  artworkId: string;
  title: string;
  coverImageUrl: string | null;
  quantity: number;
  lineTotal: number;
  seller: string;
}

/**
 * Đặt hàng: địa chỉ giao hàng + ghi chú, xem lại đơn, gửi. Hai nguồn:
 * "Mua ngay" (state.buyNow từ trang tác phẩm) hoặc toàn bộ giỏ hàng.
 */
export function CheckoutPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const buyNow = (useLocation().state as BuyNowState | null)?.buyNow ?? null;
  const [cart, setCart] = useState<Cart | null>(null);
  const [form, setForm] = useState<ShippingAddress>(() => {
    const s = savedAddress();
    return {
      fullName: s.fullName ?? user?.fullName ?? '',
      phone: s.phone ?? user?.phone ?? '',
      line1: s.line1 ?? '',
      ward: s.ward ?? '',
      district: s.district ?? '',
      province: s.province ?? user?.city ?? '',
    };
  });
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ message: string; details: string[] } | null>(null);
  const [code, setCode] = useState('');
  const [promo, setPromo] = useState<PromotionPreview | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (buyNow) return;
    const ctrl = new AbortController();
    cartApi.get(ctrl.signal).then(setCart, () => undefined);
    return () => ctrl.abort();
  }, [buyNow]);

  const lines: Line[] = buyNow
    ? [
        {
          artworkId: buyNow.artworkId,
          title: buyNow.title,
          coverImageUrl: buyNow.coverImageUrl,
          quantity: buyNow.quantity,
          lineTotal: buyNow.unitPrice * buyNow.quantity,
          seller: buyNow.sellerName ?? '',
        },
      ]
    : (cart?.groups ?? []).flatMap((g) =>
        g.items
          .filter((l) => !l.problem)
          .map((l) => ({
            artworkId: l.artworkId,
            title: l.title,
            coverImageUrl: l.coverImageUrl,
            quantity: l.quantity,
            lineTotal: l.lineTotal,
            seller: g.seller.displayName,
          })),
      );
  const subtotal = lines.reduce((n, l) => n + l.lineTotal, 0);
  const discount = promo?.subtotal === subtotal ? promo.discountAmount : 0;
  const total = subtotal - discount;
  const buyNowItems = buyNow
    ? [{ artworkId: buyNow.artworkId, quantity: buyNow.quantity }]
    : undefined;

  async function applyCode() {
    const c = code.trim();
    if (!c) return;
    setChecking(true);
    setPromoError(null);
    try {
      setPromo(await promotionsApi.preview(c, buyNowItems));
    } catch (err) {
      setPromo(null);
      setPromoError(err instanceof ApiError ? err.message : 'Không kiểm tra được mã');
    } finally {
      setChecking(false);
    }
  }
  const set = (k: keyof ShippingAddress) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const order = await ordersApi.create({
        shippingAddress: form,
        buyerNote: note.trim() || undefined,
        items: buyNowItems,
        promotionCode: promo && discount ? promo.code : undefined,
      });
      try {
        localStorage.setItem(ADDRESS_KEY, JSON.stringify(form));
      } catch {
        // trình duyệt chặn lưu trữ: bỏ qua
      }
      refreshCartCount();
      navigate(`/orders/${order.id}`, { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? { message: err.message, details: err.details.filter((d) => d !== err.message) }
          : { message: 'Không đặt được hàng, vui lòng thử lại', details: [] },
      );
      setSubmitting(false);
    }
  }

  if (!buyNow && cart && lines.length === 0) {
    return (
      <div className="empty">
        <p className="empty__title">Không có tác phẩm nào để đặt.</p>
        <Link to="/cart" className="btn btn--outline">
          Về giỏ hàng
        </Link>
      </div>
    );
  }

  return (
    <form className="commerce-page" onSubmit={(e) => void submit(e)} noValidate>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Đặt hàng</h1>
          <p className="page-head__desc">
            Tác phẩm được giữ cho bạn trong 15 phút để thanh toán. Miễn phí vận chuyển.
          </p>
        </div>
      </header>

      <div className="checkout-layout">
        <div className="checkout-layout__main">
          <section className="order-card">
            <h2 className="order-card__seller">Địa chỉ giao hàng</h2>
            <div className="form-grid">
              <label className="field">
                <span className="field__label">Họ tên người nhận</span>
                <input
                  className="input"
                  required
                  autoComplete="name"
                  value={form.fullName}
                  onChange={set('fullName')}
                />
              </label>
              <label className="field">
                <span className="field__label">Số điện thoại</span>
                <input
                  className="input"
                  required
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="0912 345 678"
                  value={form.phone}
                  onChange={set('phone')}
                />
              </label>
              <label className="field form-grid__wide">
                <span className="field__label">Địa chỉ (số nhà, đường)</span>
                <input
                  className="input"
                  required
                  autoComplete="address-line1"
                  value={form.line1}
                  onChange={set('line1')}
                />
              </label>
              <label className="field">
                <span className="field__label">Phường / Xã</span>
                <input className="input" value={form.ward ?? ''} onChange={set('ward')} />
              </label>
              <label className="field">
                <span className="field__label">Quận / Huyện</span>
                <input className="input" value={form.district ?? ''} onChange={set('district')} />
              </label>
              <label className="field form-grid__wide">
                <span className="field__label">Tỉnh / Thành phố</span>
                <input
                  className="input"
                  required
                  autoComplete="address-level1"
                  value={form.province}
                  onChange={set('province')}
                />
              </label>
              <label className="field form-grid__wide">
                <span className="field__label">Ghi chú cho nghệ sĩ (không bắt buộc)</span>
                <textarea
                  className="input"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            </div>
          </section>
        </div>

        <aside className="summary-card">
          <h2>Đơn hàng</h2>
          {!buyNow && !cart ? (
            <p className="field__hint">Đang tải…</p>
          ) : (
            <ul className="mini-lines">
              {lines.map((l) => (
                <li key={l.artworkId}>
                  {l.coverImageUrl ? (
                    <img src={l.coverImageUrl} alt="" />
                  ) : (
                    <span className="mini-lines__blank" />
                  )}
                  <span>
                    <strong>{l.title}</strong>
                    <small>
                      {l.seller}
                      {l.quantity > 1 && ` · ×${l.quantity}`}
                    </small>
                  </span>
                  <span>{vnd(l.lineTotal)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="promo-box">
            {promo && discount ? (
              <p className="promo-box__applied">
                <span>
                  Mã <strong>{promo.code}</strong>
                  {promo.description && <small>{promo.description}</small>}
                </span>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => {
                    setPromo(null);
                    setCode('');
                  }}
                >
                  Bỏ mã
                </button>
              </p>
            ) : (
              <div className="promo-box__row">
                <label className="sr-only" htmlFor="promo-code">
                  Mã giảm giá
                </label>
                <input
                  id="promo-code"
                  className="input"
                  placeholder="Mã giảm giá"
                  value={code}
                  maxLength={32}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase());
                    setPromoError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void applyCode();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn--outline"
                  disabled={checking || !code.trim() || lines.length === 0}
                  onClick={() => void applyCode()}
                >
                  {checking ? 'Đang kiểm tra…' : 'Áp dụng'}
                </button>
              </div>
            )}
            {promoError && (
              <p className="field__error" role="alert">
                {promoError}
              </p>
            )}
          </div>
          <dl>
            {discount > 0 && (
              <>
                <div>
                  <dt>Tạm tính</dt>
                  <dd>{vnd(subtotal)}</dd>
                </div>
                <div className="summary-card__discount">
                  <dt>Giảm giá</dt>
                  <dd>−{vnd(discount)}</dd>
                </div>
              </>
            )}
            <div className="summary-card__total">
              <dt>Tổng thanh toán</dt>
              <dd>{vnd(total)}</dd>
            </div>
          </dl>
          {error && (
            <div className="alert alert--error" role="alert">
              {error.message}
              {error.details.length > 0 && (
                <ul>
                  {error.details.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <button
            type="submit"
            className="btn btn--primary btn--block"
            disabled={submitting || lines.length === 0}
          >
            {submitting ? 'Đang đặt hàng…' : 'Đặt hàng và thanh toán'}
          </button>
        </aside>
      </div>
    </form>
  );
}
