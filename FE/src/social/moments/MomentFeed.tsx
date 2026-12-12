import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../../lib/api';
import { momentsApi } from '../social-api';
import type { Moment, Page } from '../types';
import { UserChip } from '../UserChip';
import { formatDuration, timeAgo } from './moment-media';
import { MomentViewer } from './MomentViewer';

interface Props {
  /** Tải 1 trang moment còn hạn. Đổi hàm (đổi phạm vi / người) => truyền `key` mới để tải lại từ đầu. */
  load: (page: number, signal: AbortSignal) => Promise<Page<Moment>>;
  /** Hiện tên + avatar người đăng trên từng ô (feed chung). Trang nghệ sĩ thì không cần. */
  showAuthor?: boolean;
  empty: ReactNode;
}

/**
 * Lưới moment công khai (trang Khám phá, trang nghệ sĩ): bấm một ô để xem toàn màn hình,
 * lướt tiếp qua các moment khác trong danh sách. Chủ moment vẫn xóa được ngay trong trình xem.
 */
export function MomentFeed({ load, showAuthor = false, empty }: Props) {
  const [items, setItems] = useState<Moment[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [viewing, setViewing] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const key = `${page}|${reload}`;
  const [loadedKey, setLoadedKey] = useState('');
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const error = failure?.key === key ? failure.message : null;
  const loading = loadedKey !== key && !error;

  useEffect(() => {
    const ctrl = new AbortController();
    load(page, ctrl.signal)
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
  }, [load, page, key]);

  async function remove(m: Moment) {
    if (!window.confirm('Xóa moment này? Ảnh / video cũng bị xóa và không khôi phục được.')) return;
    try {
      await momentsApi.remove(m.id);
      setItems((list) => list.filter((x) => x.id !== m.id));
    } catch (e) {
      window.alert(e instanceof ApiError ? e.message : 'Không xóa được moment');
    }
  }

  if (error) {
    return (
      <p className="alert alert--error" role="alert">
        {error}{' '}
        <button type="button" className="btn-link" onClick={() => setReload((n) => n + 1)}>
          Thử lại
        </button>
      </p>
    );
  }
  if (!loading && items.length === 0) return <>{empty}</>;

  return (
    <>
      <ul className="moment-grid" aria-busy={loading || undefined}>
        {items.map((m, i) => (
          <li key={m.id} className="moment-tile">
            <button
              type="button"
              className="moment-tile__open"
              aria-label={`Xem moment của ${m.author.fullName}${m.caption ? `: ${m.caption}` : ''}`}
              onClick={() => setViewing(i)}
            >
              <img src={m.thumbnailUrl} alt="" loading="lazy" />
            </button>
            {m.mediaType === 'video' && (
              <span className="moment-badge">
                ▶ {m.durationSec !== null ? formatDuration(m.durationSec) : 'Video'}
              </span>
            )}
            <div className="moment-tile__info">
              {showAuthor && <UserChip user={m.author} size={24} className="moment-tile__author" />}
              {m.caption && <p className="moment-tile__caption">{m.caption}</p>}
              <span className="moment-tile__meta">
                {timeAgo(m.createdAt)}
                {m.artworks.length > 0 && ` · ${m.artworks.length} tác phẩm`}
              </span>
            </div>
          </li>
        ))}
      </ul>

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
    </>
  );
}
