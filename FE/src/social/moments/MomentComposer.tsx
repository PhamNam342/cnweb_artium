import { useEffect, useRef, useState } from 'react';
import { artworksApi, uploadToCloudinary } from '../../artworks/artworks-api';
import type { Artwork } from '../../artworks/types';
import { useAuth } from '../../auth/auth-context';
import { Dialog } from '../../components/Dialog';
import { ApiError } from '../../lib/api';
import { momentsApi } from '../social-api';
import type { Moment, MomentMediaType } from '../types';
import {
  classifyFile,
  formatDuration,
  MOMENT_ACCEPT,
  MOMENT_LIMITS,
  readVideoDuration,
} from './moment-media';

interface Picked {
  file: File;
  type: MomentMediaType;
  url: string;
  duration: number | null;
}

type Phase = 'idle' | 'uploading' | 'saving';

function errorText(e: unknown, step: 'upload' | 'save'): string {
  if (e instanceof DOMException && e.name === 'AbortError') return 'Đã hủy tải lên';
  if (e instanceof ApiError && e.status === 503) {
    return 'Máy chủ chưa cấu hình Cloudinary nên chưa đăng moment được';
  }
  if (e instanceof ApiError) return e.message;
  const msg = e instanceof Error ? e.message : '';
  return step === 'upload'
    ? `Không tải được tệp lên${msg ? `: ${msg}` : ''}`
    : msg || 'Không đăng được moment, vui lòng thử lại';
}

/**
 * Đăng moment: chọn 1 ảnh hoặc 1 video ≤ 60 giây → xem trước → chú thích + gắn tối đa 5 tác phẩm
 * → upload thẳng lên Cloudinary (có % tiến độ, hủy được) → POST /moments.
 * Lỗi ở bước nào thì báo lỗi bước đó, giữ nguyên tệp và chú thích để thử lại.
 */
export function MomentComposer({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (m: Moment) => void;
}) {
  const { user } = useAuth();
  const isSeller = user?.role === 'seller';
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [caption, setCaption] = useState('');
  const [chosen, setChosen] = useState<Artwork[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mine, setMine] = useState<Artwork[] | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (picked) URL.revokeObjectURL(picked.url);
    },
    [picked],
  );
  // Đóng hộp thoại khi đang tải => hủy luôn request upload
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!pickerOpen || mine) return;
    const ctrl = new AbortController();
    artworksApi
      .listMine({ status: 'published', pageSize: 50 }, ctrl.signal)
      .then((r) => setMine(r.items))
      .catch(() => {
        if (!ctrl.signal.aborted) setMine([]);
      });
    return () => ctrl.abort();
  }, [pickerOpen, mine]);

  const busy = phase !== 'idle';
  const captionTooLong = caption.trim().length > MOMENT_LIMITS.maxCaption;

  async function pick(file: File) {
    setError(null);
    const c = classifyFile(file);
    if (c.error) {
      setFileError(c.error);
      return;
    }
    let duration: number | null = null;
    if (c.type === 'video') {
      setChecking(true);
      try {
        duration = await readVideoDuration(file);
      } catch (e) {
        setFileError(e instanceof Error ? e.message : 'Không đọc được video này');
        return;
      } finally {
        setChecking(false);
      }
      // null = trình duyệt không đọc được thời lượng: vẫn cho đăng, backend kiểm thời lượng thật
      if (duration !== null && duration > MOMENT_LIMITS.maxVideoSeconds) {
        setFileError(`Video dài hơn ${MOMENT_LIMITS.maxVideoSeconds} giây`);
        return;
      }
    }
    setFileError(null);
    setPicked({ file, type: c.type, url: URL.createObjectURL(file), duration });
  }

  function toggleArtwork(a: Artwork) {
    setChosen((list) =>
      list.some((x) => x.id === a.id)
        ? list.filter((x) => x.id !== a.id)
        : list.length >= MOMENT_LIMITS.maxArtworks
          ? list
          : [...list, a],
    );
  }

  async function submit() {
    if (!picked || busy || captionTooLong) return;
    setError(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let step: 'upload' | 'save' = 'upload';
    try {
      setPhase('uploading');
      setProgress(0);
      const ticket = await momentsApi.uploadTicket(picked.type);
      if (picked.file.size > ticket.maxBytes) {
        throw new Error(`Tệp vượt quá ${Math.round(ticket.maxBytes / 1024 / 1024)} MB`);
      }
      const r = await uploadToCloudinary(
        picked.file,
        ticket,
        ticket.items[0],
        setProgress,
        ctrl.signal,
      );
      step = 'save';
      setPhase('saving');
      const moment = await momentsApi.create({
        media: {
          publicId: r.publicId,
          version: r.version,
          signature: r.signature,
          mediaType: picked.type,
        },
        caption: caption.trim() || undefined,
        artworkIds: chosen.length ? chosen.map((a) => a.id) : undefined,
      });
      onCreated(moment);
    } catch (e) {
      setError(errorText(e, step));
      setPhase('idle');
    } finally {
      abortRef.current = null;
    }
  }

  return (
    <Dialog title="Đăng moment" onClose={busy ? () => undefined : onClose} size="md">
      {!picked ? (
        <div
          className="dropzone"
          data-over={dragOver || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files[0];
            if (f) void pick(f);
          }}
        >
          <div className="dropzone__art" aria-hidden="true">
            <span />
            <span>+</span>
          </div>
          <h3 className="dropzone__title">Chọn một ảnh hoặc video</h3>
          <p className="dropzone__hint">
            Ảnh JPG, PNG, WEBP ≤ {MOMENT_LIMITS.maxImageBytes / 1024 / 1024} MB · Video MP4, MOV,
            WEBM ≤ {MOMENT_LIMITS.maxVideoSeconds} giây, ≤{' '}
            {MOMENT_LIMITS.maxVideoBytes / 1024 / 1024} MB. Moment hiển thị trong 24 giờ.
          </p>
          <button
            type="button"
            className="btn btn--outline"
            disabled={checking}
            onClick={() => inputRef.current?.click()}
          >
            {checking ? 'Đang kiểm tra video…' : 'Chọn tệp'}
          </button>
          <input
            ref={inputRef}
            type="file"
            hidden
            accept={MOMENT_ACCEPT}
            data-testid="moment-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pick(f);
              e.target.value = '';
            }}
          />
          {fileError && (
            <p className="field__error" role="alert">
              {fileError}
            </p>
          )}
        </div>
      ) : (
        <div className="moment-composer">
          <div className="moment-composer__preview">
            {picked.type === 'image' ? (
              <img src={picked.url} alt="Ảnh xem trước" />
            ) : (
              <video src={picked.url} controls muted playsInline aria-label="Video xem trước" />
            )}
            {picked.duration !== null && (
              <span className="moment-badge">▶ {formatDuration(picked.duration)}</span>
            )}
            {!busy && (
              <button
                type="button"
                className="btn btn--light btn--sm moment-composer__change"
                onClick={() => setPicked(null)}
              >
                Đổi tệp
              </button>
            )}
          </div>

          <div className="moment-composer__side">
            <div className="field">
              <label className="field__label" htmlFor="moment-caption">
                Chú thích
              </label>
              <textarea
                id="moment-caption"
                className="input"
                rows={3}
                placeholder="Bạn đang làm gì?"
                value={caption}
                disabled={busy}
                aria-invalid={captionTooLong || undefined}
                onChange={(e) => setCaption(e.target.value)}
              />
              <div className="field__row">
                <span className="field__hint" />
                <span className="field__hint" data-over={captionTooLong || undefined}>
                  {caption.trim().length}/{MOMENT_LIMITS.maxCaption}
                </span>
              </div>
            </div>

            {isSeller && (
              <div className="field">
                <span className="field__label">
                  Gắn tác phẩm{' '}
                  <small>
                    ({chosen.length}/{MOMENT_LIMITS.maxArtworks})
                  </small>
                </span>
                {chosen.length > 0 && (
                  <ul className="moment-chosen" aria-label="Tác phẩm đã gắn">
                    {chosen.map((a) => (
                      <li key={a.id}>
                        {a.coverImage && <img src={a.coverImage.thumbUrl} alt="" />}
                        <span>{a.title}</span>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Bỏ gắn ${a.title}`}
                          disabled={busy}
                          onClick={() => toggleArtwork(a)}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className="btn-link"
                  disabled={busy}
                  aria-expanded={pickerOpen}
                  onClick={() => setPickerOpen((o) => !o)}
                >
                  {pickerOpen ? 'Ẩn danh sách tác phẩm' : 'Chọn tác phẩm đã đăng'}
                </button>
                {pickerOpen && (
                  <div className="moment-picker">
                    {mine === null ? (
                      <p className="field__hint">Đang tải…</p>
                    ) : mine.length === 0 ? (
                      <p className="field__hint">Bạn chưa có tác phẩm nào đang hiển thị.</p>
                    ) : (
                      mine.map((a) => {
                        const on = chosen.some((x) => x.id === a.id);
                        const full = !on && chosen.length >= MOMENT_LIMITS.maxArtworks;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            className="moment-picker__item"
                            aria-pressed={on}
                            disabled={full || busy}
                            title={
                              full ? `Gắn tối đa ${MOMENT_LIMITS.maxArtworks} tác phẩm` : a.title
                            }
                            onClick={() => toggleArtwork(a)}
                          >
                            {a.coverImage ? (
                              <img src={a.coverImage.thumbUrl} alt="" />
                            ) : (
                              <span className="moment-picker__blank" />
                            )}
                            <span>{a.title}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {phase === 'uploading' && (
        <div className="moment-progress" role="status">
          <span>Đang tải lên… {progress}%</span>
          <progress max={100} value={progress} />
        </div>
      )}
      {phase === 'saving' && (
        <p className="field__hint" role="status">
          Đang đăng…
        </p>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}

      <div className="modal__footer-actions">
        {phase === 'uploading' ? (
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => abortRef.current?.abort()}
          >
            Hủy tải lên
          </button>
        ) : (
          <button type="button" className="btn btn--outline" disabled={busy} onClick={onClose}>
            Đóng
          </button>
        )}
        <button
          type="button"
          className="btn btn--primary"
          disabled={!picked || busy || captionTooLong}
          onClick={() => void submit()}
        >
          {busy ? 'Đang đăng…' : 'Đăng moment'}
        </button>
      </div>
    </Dialog>
  );
}
