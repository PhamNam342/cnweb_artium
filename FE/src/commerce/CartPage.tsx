import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { setCartCount } from './cart-store';
import { cartApi } from './commerce-api';
import { vnd } from './labels';
import type { Cart } from './types';

/** Giỏ hàng: nhóm theo nghệ sĩ, sửa số lượng, bỏ món; món không mua được thì báo lý do và không tính tiền. */
export function CartPage() {
  const navigate = useNavigate();
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    cartApi.get(ctrl.signal).then(
      (c) => {
        setCart(c);
        setCartCount(c.itemCount);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được giỏ hàng');
      },
    );
    return () => ctrl.abort();
  }, []);

  async function run(artworkId: string, op: () => Promise<Cart>) {
    setBusy(artworkId);
    setError(null);
    try {
      const c = await op();
      setCart(c);
      setCartCount(c.itemCount);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không cập nhật được giỏ hàng');
    } finally {
      setBusy(null);
    }
  }

  if (!cart) {
    return error ? (
      <p className="alert alert--error">{error}</p>
    ) : (
      <div className="page-center" style={{ minHeight: 240 }} role="status">
        <span className="spinner" aria-hidden="true" />
      </div>
    );
  }

  const lines = cart.groups.flatMap((g) => g.items);
  const okCount = lines.filter((l) => !l.problem).reduce((n, l) => n + l.quantity, 0);

  return (
    <div className="commerce-page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Giỏ hàng</h1>
          <p className="page-head__desc">
            {cart.itemCount ? `${cart.itemCount} tác phẩm` : 'Chưa có tác phẩm nào'}
          </p>
        </div>
      </header>

      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}

      {lines.length === 0 ? (
        <div className="empty">
          <p className="empty__title">Giỏ hàng đang trống.</p>
          <Link to="/home" className="btn btn--outline">
            Khám phá tác phẩm
          </Link>
        </div>
      ) : (
        <div className="checkout-layout">
          <div className="checkout-layout__main">
            {cart.groups.map((g) => (
              <section key={g.seller.id} className="order-card">
                <h2 className="order-card__seller">{g.seller.displayName}</h2>
                <ul className="line-list">
                  {g.items.map((l) => (
                    <li
                      key={l.artworkId}
                      className="line"
                      data-problem={l.problem ? true : undefined}
                    >
                      <Link to={`/artworks/${l.artworkId}`} className="line__thumb">
                        {l.coverImageUrl ? <img src={l.coverImageUrl} alt="" /> : <span />}
                      </Link>
                      <div className="line__body">
                        <Link to={`/artworks/${l.artworkId}`} className="line__title">
                          {l.title}
                        </Link>
                        {l.unitPrice !== null && (
                          <span className="line__price">{vnd(l.unitPrice)}</span>
                        )}
                        {l.problem && <span className="line__problem">{l.problem}</span>}
                        <div className="line__controls">
                          {l.available > 1 && !l.problem ? (
                            <label className="line__qty">
                              <span className="sr-only">Số lượng {l.title}</span>
                              <select
                                value={l.quantity}
                                disabled={busy === l.artworkId}
                                onChange={(e) =>
                                  void run(l.artworkId, () =>
                                    cartApi.setQuantity(l.artworkId, Number(e.target.value)),
                                  )
                                }
                              >
                                {Array.from(
                                  { length: Math.min(l.available, 20) },
                                  (_, i) => i + 1,
                                ).map((n) => (
                                  <option key={n} value={n}>
                                    {n}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            <span className="field__hint">SL: {l.quantity}</span>
                          )}
                          <button
                            type="button"
                            className="btn-link"
                            disabled={busy === l.artworkId}
                            onClick={() => void run(l.artworkId, () => cartApi.remove(l.artworkId))}
                          >
                            Bỏ khỏi giỏ
                          </button>
                        </div>
                      </div>
                      <span className="line__total">{l.problem ? '—' : vnd(l.lineTotal)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          <aside className="summary-card">
            <h2>Tóm tắt</h2>
            <dl>
              <div>
                <dt>Tạm tính ({okCount} tác phẩm)</dt>
                <dd>{vnd(cart.subtotal)}</dd>
              </div>
              <div>
                <dt>Phí vận chuyển</dt>
                <dd>Miễn phí</dd>
              </div>
              <div className="summary-card__total">
                <dt>Tổng cộng</dt>
                <dd>{vnd(cart.subtotal)}</dd>
              </div>
            </dl>
            {cart.hasProblems && (
              <p className="alert alert--error">
                Bỏ các tác phẩm không còn mua được khỏi giỏ để tiếp tục.
              </p>
            )}
            <button
              type="button"
              className="btn btn--primary btn--block"
              disabled={cart.hasProblems || okCount === 0}
              onClick={() => navigate('/checkout')}
            >
              Tiến hành đặt hàng
            </button>
          </aside>
        </div>
      )}
    </div>
  );
}
