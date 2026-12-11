import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { formatDateTime, vnd } from '../commerce/labels';
import { AppHeader } from '../components/AppHeader';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { crmApi } from './crm-api';
import type { PublicPrivateView } from './types';

/**
 * /pv/:token — phòng xem riêng cho khách (không cần đăng nhập, chỉ cần link).
 * Có mật khẩu thì hỏi trước; hết hạn / thu hồi thì báo rõ.
 */
export function PublicPrivateViewPage() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const inviteeId = params.get('i');
  const { user } = useAuth();
  const [data, setData] = useState<PublicPrivateView | null>(null);
  const [error, setError] = useState<{ title: string; text: string } | null>(null);
  const [password, setPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.openView(token, inviteeId, ctrl.signal).then(setData, (e: unknown) => {
      if (ctrl.signal.aborted) return;
      setError(
        e instanceof ApiError && e.status === 410
          ? {
              title: 'Phòng xem đã hết hạn',
              text: 'Link này đã hết hạn hoặc hết lượt xem. Hãy liên hệ nghệ sĩ để nhận link mới.',
            }
          : e instanceof ApiError && e.status === 404
            ? {
                title: 'Link không còn hiệu lực',
                text: 'Link không đúng hoặc đã bị nghệ sĩ thu hồi.',
              }
            : { title: 'Không mở được', text: 'Vui lòng thử lại sau.' },
      );
    });
    return () => ctrl.abort();
  }, [token, inviteeId]);

  async function unlock() {
    setBusy(true);
    setUnlockError(null);
    try {
      setData(await crmApi.unlockView(token, password, inviteeId));
    } catch (e) {
      setUnlockError(
        e instanceof ApiError && e.status === 401
          ? 'Mật khẩu không đúng'
          : e instanceof ApiError
            ? e.message
            : 'Không mở được',
      );
    } finally {
      setBusy(false);
    }
  }

  const room: Extract<PublicPrivateView, { locked: false }> | null =
    data && data.locked === false ? data : null;
  return (
    <>
      {user ? (
        <AppHeader />
      ) : (
        <header className="pv-header">
          <Link to="/" className="logo" style={{ fontSize: 24 }}>
            ARTIUM
          </Link>
          <Link to="/login" className="ev-btn">
            Đăng nhập
          </Link>
        </header>
      )}
      <main className="pv-main">
        {error ? (
          <div className="pv-card pv-card--center">
            <Icon name="shield" size={32} aria-hidden />
            <h1>{error.title}</h1>
            <p>{error.text}</p>
          </div>
        ) : !data ? (
          <p className="field__hint">Đang mở…</p>
        ) : data.locked ? (
          <form
            className="pv-card pv-card--center"
            onSubmit={(e) => {
              e.preventDefault();
              void unlock();
            }}
          >
            <span className="pv-kicker">{data.sellerName} mời bạn xem riêng</span>
            <h1>{data.title}</h1>
            <p>Bộ sưu tập này có mật khẩu. Nhập mật khẩu nghệ sĩ đã gửi cho bạn.</p>
            <input
              type="password"
              className="ev-input ev-input--pill"
              aria-label="Mật khẩu"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {unlockError && (
              <p className="alert alert--error" role="alert">
                {unlockError}
              </p>
            )}
            <button
              type="submit"
              className="btn btn--primary ev-modal__btn"
              disabled={busy || !password}
            >
              {busy ? 'Đang mở…' : 'Xem bộ sưu tập'}
            </button>
          </form>
        ) : room ? (
          <article className="pv-room">
            <header className="pv-room__head">
              <span className="pv-kicker">
                Phòng xem riêng của{' '}
                {room.sellerSlug ? (
                  <Link to={`/artists/${room.sellerSlug}`}>{room.sellerName}</Link>
                ) : (
                  room.sellerName
                )}
              </span>
              <h1>{room.title}</h1>
              {room.description && <p className="pv-room__desc">{room.description}</p>}
              {room.expiresAt && (
                <span className="ev-muted">
                  <Icon name="clock" size={14} aria-hidden /> Mở đến{' '}
                  {formatDateTime(room.expiresAt)}
                </span>
              )}
            </header>
            {room.artworks.length === 0 ? (
              <p className="field__hint">Bộ sưu tập chưa có tác phẩm.</p>
            ) : (
              <ul className="pv-artworks">
                {room.artworks.map((a) => (
                  <li key={a.artworkId} className="pv-artwork">
                    <div className="pv-artwork__img">
                      {a.coverImageUrl ? (
                        <img src={a.coverImageUrl} alt={a.title} loading="lazy" />
                      ) : (
                        <Icon name="image" size={40} aria-hidden />
                      )}
                    </div>
                    <div className="pv-artwork__text">
                      <strong>{a.title}</strong>
                      {a.note && <p>{a.note}</p>}
                      <span className="pv-artwork__meta">
                        {a.status === 'draft'
                          ? 'Xem trước — chưa mở bán'
                          : a.status === 'sold_out'
                            ? 'Đã bán'
                            : room.showPrices && a.price !== null
                              ? vnd(a.price)
                              : 'Liên hệ nghệ sĩ'}
                      </span>
                      {a.purchasable && (
                        <Link to={`/artworks/${a.artworkId}`} className="ev-btn ev-btn--primary">
                          Xem &amp; mua
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </article>
        ) : null}
      </main>
    </>
  );
}
