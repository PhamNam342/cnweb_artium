import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { setCartCount } from './cart-store';
import { cartApi } from './commerce-api';

export interface BuyItem {
  artworkId: string;
  title: string;
  coverImageUrl: string | null;
  unitPrice: number;
  sellerName: string | null;
}

/** State gửi sang /checkout khi bấm "Mua ngay" (không qua giỏ). */
export interface BuyNowState {
  buyNow: BuyItem & { quantity: number };
}

/**
 * Nút mua ở trang tác phẩm: chọn số lượng (khi còn nhiều bản), "Thêm vào giỏ", "Mua ngay".
 * Chưa đăng nhập thì chuyển tới trang đăng nhập rồi quay lại.
 */
export function BuyBox({
  item,
  available,
  signedIn,
}: {
  item: BuyItem;
  available: number;
  signedIn: boolean;
}) {
  const navigate = useNavigate();
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const max = Math.max(1, Math.min(available, 20));

  const requireLogin = () => {
    navigate('/login', { state: { from: `/artworks/${item.artworkId}` } });
  };

  async function addToCart() {
    if (!signedIn) return requireLogin();
    setBusy(true);
    setMessage(null);
    try {
      const cart = await cartApi.add(item.artworkId, quantity);
      setCartCount(cart.itemCount);
      setMessage({ ok: true, text: 'Đã thêm vào giỏ hàng' });
    } catch (e) {
      setMessage({
        ok: false,
        text: e instanceof ApiError ? e.message : 'Không thêm được vào giỏ',
      });
    } finally {
      setBusy(false);
    }
  }

  function buyNow() {
    if (!signedIn) return requireLogin();
    const state: BuyNowState = { buyNow: { ...item, quantity } };
    navigate('/checkout', { state });
  }

  return (
    <div className="buy-box">
      {available > 1 && (
        <label className="buy-box__qty">
          <span>Số lượng</span>
          <select value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
            {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <span className="field__hint">Còn {available} bản</span>
        </label>
      )}
      <div className="buy-box__actions">
        <button
          type="button"
          className="btn btn--primary btn--block"
          disabled={busy}
          onClick={buyNow}
        >
          Mua ngay
        </button>
        <button
          type="button"
          className="btn btn--outline btn--block"
          disabled={busy}
          onClick={() => void addToCart()}
        >
          {busy ? 'Đang thêm…' : 'Thêm vào giỏ'}
        </button>
      </div>
      {message && (
        <p className={`buy-box__msg${message.ok ? '' : ' buy-box__msg--error'}`} role="status">
          {message.text}
          {message.ok && (
            <>
              {' · '}
              <Link to="/cart">Xem giỏ hàng</Link>
            </>
          )}
        </p>
      )}
      <p className="field__hint">
        Thanh toán an toàn qua cổng thanh toán trực tuyến (thẻ ATM, QR ngân hàng).
      </p>
    </div>
  );
}
