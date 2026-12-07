import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import type { Moment } from '../types';
import { UserChip } from '../UserChip';
import { IMAGE_DURATION_MS, timeAgo } from './moment-media';

interface Props {
  moments: Moment[];
  startIndex: number;
  onClose: () => void;
  /** Chủ moment bấm Xóa (trang cha gọi API và bỏ moment khỏi danh sách). */
  onDelete?: (m: Moment) => void;
}

/**
 * Xem moment toàn màn hình kiểu story.
 * - Ảnh hiện 5 giây rồi tự chuyển; video tự phát (tắt tiếng), hết video thì chuyển.
 * - ← / → hoặc bấm nửa trái / phải để lùi / tiến; Esc hoặc × để đóng; Space hoặc nhấn giữ để tạm dừng.
 * Issue 05 sẽ thêm: like, bình luận, đếm lượt xem, chuyển qua moment của người khác trong feed.
 */
export function MomentViewer({ moments, startIndex, onClose, onDelete }: Props) {
  const [rawIndex, setIndex] = useState(startIndex);
  // Danh sách có thể bị rút ngắn (vừa xóa moment) => luôn giữ chỉ số hợp lệ
  const index = Math.min(rawIndex, Math.max(0, moments.length - 1));
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  /** Tiến độ của moment hiện tại, 0 → 1 (vẽ thanh trên cùng). */
  const [progress, setProgress] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const current = moments[index];

  const next = useCallback(() => {
    if (index + 1 >= moments.length) onClose();
    else {
      setIndex(index + 1);
      setProgress(0);
    }
  }, [index, moments.length, onClose]);
  const prev = useCallback(() => {
    setIndex(Math.max(0, index - 1));
    setProgress(0);
  }, [index]);

  // Xóa hết moment trong danh sách => đóng
  useEffect(() => {
    if (moments.length === 0) onClose();
  }, [moments.length, onClose]);

  // Ảnh: đếm 5 giây (dừng khi tạm dừng), hết giờ thì sang moment sau
  useEffect(() => {
    if (!current || current.mediaType !== 'image' || paused) return;
    const started = Date.now() - progress * IMAGE_DURATION_MS;
    const timer = setInterval(() => {
      const p = (Date.now() - started) / IMAGE_DURATION_MS;
      if (p >= 1) {
        clearInterval(timer);
        next();
      } else setProgress(p);
    }, 50);
    return () => clearInterval(timer);
    // progress chỉ dùng làm điểm bắt đầu khi tiếp tục sau tạm dừng
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, paused, next]);

  // Video: phát / dừng theo trạng thái
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused) v.pause();
    else void v.play().catch(() => undefined);
  }, [paused, current]);

  // Phím tắt + khóa cuộn trang khi đang xem
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [next, prev, onClose]);

  // Tải trước media của moment tiếp theo để chuyển không bị khựng
  useEffect(() => {
    const n = moments[index + 1];
    if (n?.mediaType === 'image') new Image().src = n.mediaUrl;
  }, [index, moments]);

  if (!current) return null;

  return createPortal(
    <div className="moment-viewer" role="dialog" aria-modal="true" aria-label="Xem moment">
      <div className="moment-viewer__stage">
        <div className="moment-viewer__bars" aria-hidden="true">
          {moments.map((m, i) => (
            <span key={m.id}>
              <span
                style={{
                  width: `${i < index ? 100 : i === index ? Math.round(progress * 100) : 0}%`,
                }}
              />
            </span>
          ))}
        </div>

        <header className="moment-viewer__top">
          <UserChip
            user={current.author}
            size={32}
            meta={current.expired ? 'Đã hết hạn' : timeAgo(current.createdAt)}
          />
          <div className="moment-viewer__tools">
            {current.mediaType === 'video' && (
              <button
                type="button"
                className="moment-viewer__btn"
                aria-label={muted ? 'Bật tiếng' : 'Tắt tiếng'}
                onClick={() => setMuted((m) => !m)}
              >
                {muted ? '🔇' : '🔊'}
              </button>
            )}
            <button
              type="button"
              className="moment-viewer__btn"
              aria-label={paused ? 'Tiếp tục' : 'Tạm dừng'}
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? '▶' : '❚❚'}
            </button>
            <button
              type="button"
              className="moment-viewer__btn"
              aria-label="Đóng"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>

        <div
          className="moment-viewer__media"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
          onClick={(e) => {
            // Chạm 1/3 bên trái: lùi, còn lại: tiến (giống story trên điện thoại)
            const r = e.currentTarget.getBoundingClientRect();
            if (e.clientX - r.left < r.width / 3) prev();
            else next();
          }}
        >
          {current.mediaType === 'image' ? (
            <img key={current.id} src={current.mediaUrl} alt={current.caption ?? 'Moment'} />
          ) : (
            <video
              key={current.id}
              ref={videoRef}
              src={current.mediaUrl}
              poster={current.thumbnailUrl}
              autoPlay
              muted={muted}
              playsInline
              aria-label={current.caption ?? 'Moment video'}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration > 0) setProgress(v.currentTime / v.duration);
              }}
              onEnded={next}
            />
          )}
        </div>

        <button
          type="button"
          className="moment-viewer__nav moment-viewer__nav--prev"
          aria-label="Moment trước"
          disabled={index === 0}
          onClick={prev}
        >
          <Icon name="arrowLeft" />
        </button>
        <button
          type="button"
          className="moment-viewer__nav moment-viewer__nav--next"
          aria-label="Moment sau"
          onClick={next}
        >
          <Icon name="arrowLeft" style={{ transform: 'rotate(180deg)' }} />
        </button>

        <footer className="moment-viewer__bottom">
          {current.caption && <p className="moment-viewer__caption">{current.caption}</p>}
          {current.artworks.length > 0 && (
            <ul className="moment-viewer__artworks" aria-label="Tác phẩm trong moment">
              {current.artworks.map((a) => (
                <li key={a.id}>
                  <Link to={`/artworks/${a.id}`} onClick={onClose}>
                    {a.coverImageUrl && <img src={a.coverImageUrl} alt="" />}
                    <span>{a.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {current.canDelete && (
            <div className="moment-viewer__owner">
              <span>👁 {current.viewCount} lượt xem</span>
              {onDelete && (
                <button
                  type="button"
                  className="moment-viewer__delete"
                  onClick={() => {
                    setPaused(true);
                    onDelete(current);
                  }}
                >
                  Xóa moment
                </button>
              )}
            </div>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
