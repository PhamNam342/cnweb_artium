import { useEffect, useState } from 'react';
import { Menu } from '../../components/Menu';
import { ApiError } from '../../lib/api';
import { momentsApi } from '../social-api';
import type { Moment } from '../types';
import { expiryLabel, formatDuration } from './moment-media';
import { MomentComposer } from './MomentComposer';
import { MomentViewer } from './MomentViewer';

type Tab = 'active' | 'expired';
const TABS: { id: Tab; label: string }[] = [
  { id: 'active', label: 'Đang hiển thị' },
  { id: 'expired', label: 'Đã hết hạn' },
];

/**
 * Trang "Moments" của tôi: đăng moment, xem moment đang hiển thị / đã hết hạn, xóa.
 * Feed công khai: tab Moments ở trang Khám phá (MomentsTab) và trang nghệ sĩ (ArtistMoments).
 */
export function MomentsPage() {
  const [tab, setTab] = useState<Tab>('active');
  const [items, setItems] = useState<Moment[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [flash, setFlash] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  /** Vị trí moment đang xem toàn màn hình; null = không xem. */
  const [viewing, setViewing] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  /** Bộ lọc ứng với dữ liệu / lỗi đang hiển thị — khác bộ lọc hiện tại nghĩa là đang tải. */
  const key = `${tab}|${page}|${reload}`;
  const [loadedKey, setLoadedKey] = useState('');
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const error = failure?.key === key ? failure.message : null;
  const loading = loadedKey !== key && !error;

  useEffect(() => {
    const ctrl = new AbortController();
    momentsApi
      .listMine(tab, page, ctrl.signal)
      .then((r) => {
        setItems((prev) => (page === 1 ? r.items : [...prev, ...r.items]));
        setTotalPages(r.totalPages);
        setLoadedKey(key);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) {
          setFailure({ key, message: e instanceof ApiError ? e.message : 'Không tải được moment' });
        }
      });
    return () => ctrl.abort();
  }, [tab, page, key]);

  function switchTab(t: Tab) {
    if (t === tab) return;
    setItems([]);
    setPage(1);
    setTab(t);
  }

  async function remove(m: Moment): Promise<boolean> {
    if (!window.confirm('Xóa moment này? Ảnh / video cũng bị xóa và không khôi phục được.')) {
      return false;
    }
    try {
      await momentsApi.remove(m.id);
      setItems((list) => list.filter((x) => x.id !== m.id));
      setFlash('Đã xóa moment');
      return true;
    } catch (e) {
      setFlash(e instanceof ApiError ? e.message : 'Không xóa được moment');
      return false;
    }
  }

  return (
    <div className="moments-page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Moments</h1>
          <p className="page-head__desc">
            Chia sẻ khoảnh khắc sáng tác bằng một ảnh hoặc video ngắn. Moment hiển thị công khai
            trong 24 giờ ở trang Khám phá và trên trang nghệ sĩ của bạn (nếu có).
          </p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setComposing(true)}>
          Đăng moment
        </button>
      </header>

      {flash && (
        <p className="alert alert--info" role="status">
          {flash}
        </p>
      )}

      <div className="tabs" role="tablist" aria-label="Trạng thái moment">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className="tab"
            onClick={() => switchTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <p className="alert alert--error" role="alert">
          {error}{' '}
          <button type="button" className="btn-link" onClick={() => setReload((n) => n + 1)}>
            Thử lại
          </button>
        </p>
      )}

      {!loading && !error && items.length === 0 ? (
        <div className="empty">
          <p className="empty__title">
            {tab === 'active'
              ? 'Bạn chưa có moment nào đang hiển thị.'
              : 'Chưa có moment nào hết hạn.'}
          </p>
          {tab === 'active' && (
            <button type="button" className="btn btn--outline" onClick={() => setComposing(true)}>
              Đăng moment đầu tiên
            </button>
          )}
        </div>
      ) : (
        <ul className="moment-grid" aria-busy={loading || undefined}>
          {items.map((m, i) => (
            <li key={m.id} className="moment-tile" data-expired={m.expired || undefined}>
              <button
                type="button"
                className="moment-tile__open"
                aria-label={`Xem moment${m.caption ? `: ${m.caption}` : ''}`}
                onClick={() => setViewing(i)}
              >
                <img src={m.thumbnailUrl} alt="" loading="lazy" />
              </button>
              {m.mediaType === 'video' && (
                <span className="moment-badge">
                  ▶ {m.durationSec !== null ? formatDuration(m.durationSec) : 'Video'}
                </span>
              )}
              <div className="moment-tile__menu">
                <Menu label="Thao tác moment">
                  {(close) => (
                    <button
                      type="button"
                      role="menuitem"
                      className="menu__item menu__item--danger"
                      onClick={() => {
                        close();
                        void remove(m);
                      }}
                    >
                      Xóa moment
                    </button>
                  )}
                </Menu>
              </div>
              <div className="moment-tile__info">
                {m.caption && <p className="moment-tile__caption">{m.caption}</p>}
                <span className="moment-tile__meta">
                  {expiryLabel(m.expiresAt)}
                  {m.artworks.length > 0 && ` · ${m.artworks.length} tác phẩm`}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {loading && <p className="field__hint">Đang tải…</p>}
      {!loading && page < totalPages && (
        <button type="button" className="btn btn--outline" onClick={() => setPage((p) => p + 1)}>
          Xem thêm
        </button>
      )}

      {viewing !== null && (
        <MomentViewer
          moments={items}
          startIndex={viewing}
          onClose={() => setViewing(null)}
          onDelete={(m) => void remove(m)}
        />
      )}

      {composing && (
        <MomentComposer
          onClose={() => setComposing(false)}
          onCreated={(m) => {
            setComposing(false);
            setFlash('Đã đăng moment');
            if (tab === 'active') setItems((list) => [m, ...list]);
            else switchTab('active');
          }}
        />
      )}
    </div>
  );
}
