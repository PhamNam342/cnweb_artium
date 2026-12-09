import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { artworksApi } from '../artworks/artworks-api';
import type { Artwork } from '../artworks/types';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { copyEventLink, errorText } from './event-utils';
import { eventsApi } from './events-api';
import type { EventDetail, EventSummary } from './types';

/** Nút "Chia sẻ" (Figma tabler-icon-share-2): sao chép link, đổi chữ khi xong. */
export function ShareButton({ id, iconOnly = false }: { id: string; iconOnly?: boolean }) {
  const [copied, setCopied] = useState(false);
  const label = copied ? 'Đã sao chép link' : 'Chia sẻ';
  return (
    <button
      type="button"
      className={iconOnly ? 'ev-btn ev-btn--icon' : 'ev-btn'}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      onClick={() =>
        void copyEventLink(id).then((ok) => {
          if (!ok) return;
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      <Icon name={copied ? 'check' : 'share'} size={20} aria-hidden />
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

/**
 * Menu ⋯ của người tổ chức (Figma "Events - Context Menu"): Sửa, Sao chép link, Tác phẩm trưng bày,
 * Đăng (bản nháp), Hủy sự kiện (đỏ), Xóa (đỏ, chỉ bản nháp).
 */
export function EventMenu({
  event: e,
  onEdit,
  onArtworks,
  onChanged,
  onRemoved,
  showEdit = true,
}: {
  event: EventSummary;
  onEdit: () => void;
  onArtworks: () => void;
  onChanged: (e: EventDetail) => void;
  onRemoved: () => void;
  showEdit?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const editable = e.status !== 'cancelled' && e.phase !== 'ended';

  async function run(fn: () => Promise<EventDetail | void>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    try {
      const res = await fn();
      if (res) onChanged(res);
      else onRemoved();
    } catch (err) {
      setError(errorText(err, 'Có lỗi, vui lòng thử lại'));
    }
  }

  return (
    <div className="ev-more">
      <Menu label={`Tùy chọn sự kiện ${e.title}`}>
        {(close) => (
          <>
            {showEdit && editable && (
              <button
                type="button"
                role="menuitem"
                className="menu__item"
                onClick={() => {
                  close();
                  onEdit();
                }}
              >
                <Icon name="edit" size={18} /> Sửa sự kiện
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="menu__item"
              onClick={() => {
                close();
                void copyEventLink(e.id);
              }}
            >
              <Icon name="link" size={18} /> Sao chép link
            </button>
            {e.status !== 'cancelled' && (
              <button
                type="button"
                role="menuitem"
                className="menu__item"
                onClick={() => {
                  close();
                  onArtworks();
                }}
              >
                <Icon name="image" size={18} /> Tác phẩm trưng bày
              </button>
            )}
            {e.status === 'draft' && (
              <button
                type="button"
                role="menuitem"
                className="menu__item"
                onClick={() => {
                  close();
                  void run(() => eventsApi.publish(e.id));
                }}
              >
                <Icon name="globe" size={18} /> Đăng sự kiện
              </button>
            )}
            {e.status === 'published' && e.phase !== 'ended' && (
              <button
                type="button"
                role="menuitem"
                className="menu__item menu__item--danger"
                onClick={() => {
                  close();
                  void run(
                    () => eventsApi.cancel(e.id),
                    `Hủy sự kiện "${e.title}"? ${e.registeredCount + e.waitlistCount > 0 ? 'Mọi người đã đăng ký sẽ nhận thông báo. ' : ''}Không hoàn tác được.`,
                  );
                }}
              >
                <Icon name="close" size={18} /> Hủy sự kiện
              </button>
            )}
            {e.status === 'draft' && (
              <button
                type="button"
                role="menuitem"
                className="menu__item menu__item--danger"
                onClick={() => {
                  close();
                  void run(() => eventsApi.remove(e.id), `Xóa bản nháp "${e.title}"?`);
                }}
              >
                <Icon name="trash" size={18} /> Xóa
              </button>
            )}
          </>
        )}
      </Menu>
      {error && (
        <p className="ev-more__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Nút "Khách" mở trang danh sách khách của sự kiện. */
export function GuestsButton({ id }: { id: string }) {
  return (
    <Link to={`/events/${id}/guests`} className="ev-btn">
      <Icon name="users" size={20} aria-hidden />
      <span>Khách</span>
    </Link>
  );
}

/** Modal chọn tác phẩm trưng bày: bấm để chọn (thứ tự = thứ tự chọn), ★ để làm nổi bật. */
export function ArtworkPickerModal({
  event,
  onClose,
  onSaved,
}: {
  event: EventDetail;
  onClose: () => void;
  onSaved: (e: EventDetail) => void;
}) {
  const [mine, setMine] = useState<Artwork[] | null>(null);
  const [picked, setPicked] = useState(
    event.artworks.map((a) => ({ artworkId: a.id, isFeatured: a.isFeatured })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    artworksApi.listMine({ status: 'published', pageSize: 50 }, ctrl.signal).then(
      (res) => setMine(res.items),
      (e: unknown) => {
        if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được tác phẩm'));
      },
    );
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      ctrl.abort();
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const toggle = (id: string) =>
    setPicked((p) =>
      p.some((x) => x.artworkId === id)
        ? p.filter((x) => x.artworkId !== id)
        : [...p, { artworkId: id, isFeatured: false }],
    );
  const star = (id: string) =>
    setPicked((p) => p.map((x) => (x.artworkId === id ? { ...x, isFeatured: !x.isFeatured } : x)));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await eventsApi.setArtworks(event.id, picked));
    } catch (e) {
      setError(errorText(e, 'Không lưu được'));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="ev-modal ev-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-label="Tác phẩm trưng bày"
      >
        <div className="ev-modal__head">
          <button type="button" className="ev-modal__close" aria-label="Đóng" onClick={onClose}>
            <Icon name="close" size={24} />
          </button>
        </div>
        <h2 className="ev-modal__title">Tác phẩm trưng bày</h2>
        <p className="ev-modal__desc">
          Chọn tác phẩm đang bán sẽ có mặt tại sự kiện. Đánh dấu ★ để làm nổi bật; thứ tự hiển thị
          theo thứ tự bạn chọn.
        </p>
        <div className="ev-modal__body">
          {!mine ? (
            <p className="field__hint">Đang tải…</p>
          ) : mine.length === 0 ? (
            <p className="field__hint">
              Bạn chưa có tác phẩm đang bán. <Link to="/studio/artworks/new">Đăng tác phẩm</Link>
            </p>
          ) : (
            <ul className="art-picker">
              {mine.map((a) => {
                const idx = picked.findIndex((p) => p.artworkId === a.id);
                const sel = idx >= 0;
                return (
                  <li key={a.id} className="art-picker__item" data-selected={sel || undefined}>
                    <button
                      type="button"
                      className="art-picker__pick"
                      aria-pressed={sel}
                      aria-label={`${sel ? 'Bỏ chọn' : 'Chọn'} ${a.title}`}
                      onClick={() => toggle(a.id)}
                    >
                      {a.coverImage ? <img src={a.coverImage.thumbUrl} alt="" /> : <span />}
                      {sel && <span className="art-picker__order">{idx + 1}</span>}
                    </button>
                    <span className="art-picker__title">{a.title}</span>
                    {sel && (
                      <button
                        type="button"
                        className="art-picker__star"
                        aria-pressed={picked[idx].isFeatured}
                        aria-label={`Nổi bật ${a.title}`}
                        title="Nổi bật"
                        onClick={() => star(a.id)}
                      >
                        ★
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {error && (
            <p className="alert alert--error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="ev-modal__foot">
          <button type="button" className="btn btn--outline ev-modal__btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="button"
            className="btn btn--primary ev-modal__btn"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? 'Đang lưu…' : `Lưu (${picked.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
