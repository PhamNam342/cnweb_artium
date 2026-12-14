import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { uploadToCloudinary } from '../artworks/artworks-api';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { errorText } from './event-utils';
import { eventsApi } from './events-api';
import { COVER_MAX_BYTES, EVENT_TYPE_LABEL, joinLocal, splitLocal } from './labels';
import type { EventCover, EventDetail, EventInput, EventType, EventVisibility } from './types';

const TYPES = Object.keys(EVENT_TYPE_LABEL) as EventType[];
const COVER_FORMATS = ['jpg', 'jpeg', 'png', 'webp', 'heic'];

/** Nhãn trường theo Figma: chữ hoa 12px đậm xám, dấu * đỏ cho trường bắt buộc. */
function Field({
  label,
  required,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="ev-field">
      <label className="ev-field__label" htmlFor={htmlFor}>
        {label}
        {required && (
          <span className="ev-field__req" aria-hidden>
            *
          </span>
        )}
      </label>
      {children}
      {hint && <span className="ev-field__hint">{hint}</span>}
    </div>
  );
}

/**
 * Modal "Tạo sự kiện" / "Sửa sự kiện" (Figma "Create Event" / "Edit Event"): rộng 600, thân cuộn,
 * nút Hủy + Tạo ở giữa. Tạo mới mặc định đăng luôn; tick "Lưu nháp" để chưa công bố.
 */
export function EventFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial?: EventDetail;
  onClose: () => void;
  onSaved: (e: EventDetail) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [s0, t0] = splitLocal(initial?.startsAt ?? null);
  const [s1, t1] = splitLocal(initial?.endsAt ?? null);
  const [d0, dt0] = splitLocal(initial?.registrationDeadline ?? null);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [type, setType] = useState<EventType | ''>(initial?.type ?? '');
  const [startDate, setStartDate] = useState(s0);
  const [startTime, setStartTime] = useState(t0);
  const [endDate, setEndDate] = useState(s1);
  const [endTime, setEndTime] = useState(t1);
  const [mode, setMode] = useState<'offline' | 'online'>(initial?.location.mode ?? 'offline');
  const [venue, setVenue] = useState(initial?.location.venue ?? '');
  const [address, setAddress] = useState(initial?.location.address ?? '');
  const [url, setUrl] = useState(initial?.location.url ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [limited, setLimited] = useState(initial ? initial.capacity !== null : false);
  const [capacity, setCapacity] = useState(String(initial?.capacity ?? 30));
  const [deadlineDate, setDeadlineDate] = useState(d0);
  const [deadlineTime, setDeadlineTime] = useState(dt0);
  const [visibility, setVisibility] = useState<EventVisibility>(initial?.visibility ?? 'public');
  const [draft, setDraft] = useState(false);
  const [coverPreview, setCoverPreview] = useState<string | null>(initial?.coverImageUrl ?? null);
  const [cover, setCover] = useState<EventCover | null | undefined>(undefined);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onType = (t: EventType | '') => {
    setType(t);
    if (t === 'online') setMode('online');
  };
  const ready = !!title.trim() && !!type && !!startDate && !!startTime && progress === null;
  const missing = [
    !title.trim() && 'tên sự kiện',
    !type && 'loại',
    !startDate && 'ngày bắt đầu',
    !startTime && 'giờ bắt đầu',
  ].filter(Boolean);

  async function onFile(file: File) {
    setError(null);
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!COVER_FORMATS.includes(ext)) return setError('Ảnh bìa chỉ nhận JPG, PNG, WEBP hoặc HEIC');
    if (file.size > COVER_MAX_BYTES) return setError('Ảnh bìa tối đa 10 MB');
    setCoverPreview(URL.createObjectURL(file));
    setProgress(0);
    try {
      const ticket = await eventsApi.uploadTicket();
      const r = await uploadToCloudinary(
        file,
        { ...ticket, maxBytes: COVER_MAX_BYTES },
        ticket.items[0],
        setProgress,
      );
      setCover({ publicId: r.publicId, version: r.version, signature: r.signature });
    } catch (e) {
      setCoverPreview(initial?.coverImageUrl ?? null);
      setError(
        e instanceof ApiError && e.status === 503
          ? 'Máy chủ chưa cấu hình Cloudinary nên chưa tải ảnh được'
          : e instanceof Error
            ? e.message
            : 'Không tải được ảnh',
      );
    } finally {
      setProgress(null);
    }
  }

  function body(): EventInput | null {
    const startsAt = joinLocal(startDate, startTime);
    // Không nhập ngày kết thúc => cùng ngày bắt đầu; không nhập giờ kết thúc => +2 giờ
    const endsAt =
      endDate || endTime
        ? joinLocal(endDate || startDate, endTime, '23:59')
        : startsAt && new Date(new Date(startsAt).getTime() + 2 * 3600 * 1000).toISOString();
    if (!title.trim()) return (setError('Nhập tên sự kiện'), null);
    if (!type) return (setError('Chọn loại sự kiện'), null);
    if (!startsAt || !endsAt) return (setError('Chọn ngày và giờ bắt đầu'), null);
    if (new Date(endsAt) <= new Date(startsAt))
      return (setError('Thời gian kết thúc phải sau thời gian bắt đầu'), null);
    const cap = Number(capacity);
    if (limited && (!Number.isInteger(cap) || cap < 1))
      return (setError('Số chỗ phải là số nguyên lớn hơn 0'), null);
    return {
      title: title.trim(),
      description: description.trim() || null,
      type,
      visibility,
      startsAt,
      endsAt,
      location:
        mode === 'online'
          ? { mode, url: url.trim() || null }
          : { mode, venue: venue.trim() || null, address: address.trim() || null },
      capacity: limited ? cap : null,
      registrationDeadline: joinLocal(deadlineDate, deadlineTime, '23:59'),
      ...(cover !== undefined ? { cover } : {}),
    };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const b = body();
    if (!b) return;
    setBusy(true);
    try {
      let res = initial ? await eventsApi.update(initial.id, b) : await eventsApi.create(b);
      if (!initial && !draft) res = await eventsApi.publish(res.id);
      onSaved(res);
    } catch (err) {
      setError(errorText(err, 'Không lưu được sự kiện'));
    } finally {
      setBusy(false);
    }
  }

  const heading = initial ? 'Sửa sự kiện' : 'Tạo sự kiện';
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="ev-modal"
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        onSubmit={(e) => void submit(e)}
      >
        <div className="ev-modal__head">
          <button type="button" className="ev-modal__close" aria-label="Đóng" onClick={onClose}>
            <Icon name="close" size={24} />
          </button>
        </div>
        <h2 className="ev-modal__title">{heading}</h2>

        <div className="ev-modal__body">
          <Field label="Tên sự kiện" required htmlFor="ev-title">
            <input
              id="ev-title"
              className="ev-input ev-input--pill"
              value={title}
              maxLength={255}
              placeholder="Nhập tên sự kiện"
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <Field label="Loại" required htmlFor="ev-type">
            <div className="ev-select">
              <select
                id="ev-type"
                className="ev-input ev-input--pill"
                value={type}
                onChange={(e) => onType(e.target.value as EventType | '')}
              >
                <option value="">Chọn loại sự kiện</option>
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EVENT_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
              <Icon name="chevronDown" size={18} aria-hidden />
            </div>
          </Field>

          <div className="ev-grid">
            <Field label="Ngày bắt đầu" required htmlFor="ev-start-date">
              <span className="ev-icon-input">
                <Icon name="calendar" size={18} aria-hidden />
                <input
                  id="ev-start-date"
                  type="date"
                  className="ev-input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </span>
            </Field>
            <Field label="Giờ bắt đầu" required htmlFor="ev-start-time">
              <span className="ev-icon-input">
                <Icon name="clock" size={18} aria-hidden />
                <input
                  id="ev-start-time"
                  type="time"
                  className="ev-input"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </span>
            </Field>
            <Field label="Ngày kết thúc" htmlFor="ev-end-date">
              <span className="ev-icon-input">
                <Icon name="calendar" size={18} aria-hidden />
                <input
                  id="ev-end-date"
                  type="date"
                  className="ev-input"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </span>
            </Field>
            <Field label="Giờ kết thúc" htmlFor="ev-end-time">
              <span className="ev-icon-input">
                <Icon name="clock" size={18} aria-hidden />
                <input
                  id="ev-end-time"
                  type="time"
                  className="ev-input"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </span>
            </Field>
          </div>
          <p className="ev-footnote">
            Múi giờ: <strong>UTC +07:00</strong> · Bỏ trống giờ kết thúc = kéo dài 2 tiếng
          </p>

          <Field label="Địa điểm">
            <div className="ev-radios" role="radiogroup" aria-label="Hình thức">
              {(
                [
                  ['offline', 'Trực tiếp'],
                  ['online', 'Online'],
                ] as const
              ).map(([m, label]) => (
                <label key={m} className="ev-radio">
                  <input
                    type="radio"
                    name="ev-mode"
                    checked={mode === m}
                    disabled={type === 'online' && m === 'offline'}
                    onChange={() => setMode(m)}
                  />
                  {label}
                </label>
              ))}
            </div>
            {mode === 'offline' ? (
              <div className="ev-stack">
                <input
                  className="ev-input"
                  aria-label="Tên địa điểm"
                  value={venue}
                  maxLength={255}
                  placeholder="Tên địa điểm, VD: Hanoi Art Space"
                  onChange={(e) => setVenue(e.target.value)}
                />
                <input
                  className="ev-input"
                  aria-label="Địa chỉ"
                  value={address}
                  maxLength={500}
                  placeholder="Số nhà, đường, quận, thành phố"
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
            ) : (
              <input
                className="ev-input"
                type="url"
                aria-label="Link tham gia"
                value={url}
                placeholder="https://meet.google.com/…"
                onChange={(e) => setUrl(e.target.value)}
              />
            )}
          </Field>

          <Field label="Giới thiệu" htmlFor="ev-desc">
            <textarea
              id="ev-desc"
              className="ev-input ev-input--area"
              rows={4}
              maxLength={5000}
              value={description}
              placeholder="Nội dung, lịch trình, ai nên tham gia…"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>

          <Field label="Ảnh bìa" hint="Ảnh ngang 16:9 trông đẹp nhất, tối đa 10 MB">
            <div className="ev-cover" data-empty={!coverPreview || undefined}>
              {coverPreview ? (
                <img src={coverPreview} alt="Ảnh bìa sự kiện" />
              ) : (
                <Icon name="image" size={28} aria-hidden />
              )}
              {progress !== null && (
                <span className="ev-cover__progress">Đang tải {progress}%</span>
              )}
            </div>
            <div className="ev-row">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                aria-label="Chọn ảnh bìa"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void onFile(f);
                }}
              />
              <button
                type="button"
                className="btn btn--outline btn--sm"
                disabled={progress !== null}
                onClick={() => fileRef.current?.click()}
              >
                {coverPreview ? 'Đổi ảnh' : 'Chọn ảnh'}
              </button>
              {coverPreview && (
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => {
                    setCoverPreview(null);
                    setCover(null);
                  }}
                >
                  Gỡ ảnh
                </button>
              )}
            </div>
          </Field>

          <div className="ev-grid">
            <Field label="Số chỗ">
              <label className="ev-check">
                <input
                  type="checkbox"
                  checked={limited}
                  onChange={(e) => setLimited(e.target.checked)}
                />
                Giới hạn số chỗ
              </label>
              {limited && (
                <input
                  className="ev-input"
                  type="number"
                  min={1}
                  aria-label="Số chỗ"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                />
              )}
            </Field>
            <Field label="Hạn đăng ký" htmlFor="ev-deadline">
              <span className="ev-icon-input">
                <Icon name="calendar" size={18} aria-hidden />
                <input
                  id="ev-deadline"
                  type="date"
                  className="ev-input"
                  value={deadlineDate}
                  onChange={(e) => setDeadlineDate(e.target.value)}
                />
              </span>
              {deadlineDate && (
                <span className="ev-icon-input">
                  <Icon name="clock" size={18} aria-hidden />
                  <input
                    type="time"
                    className="ev-input"
                    aria-label="Giờ hết hạn đăng ký"
                    value={deadlineTime}
                    onChange={(e) => setDeadlineTime(e.target.value)}
                  />
                </span>
              )}
            </Field>
          </div>

          <Field label="Ai được xem">
            <div className="ev-radios" role="radiogroup" aria-label="Ai được xem">
              {(
                [
                  ['public', 'Công khai', 'Ai cũng thấy'],
                  ['invite_only', 'Riêng tư', 'Chỉ người có link'],
                ] as const
              ).map(([v, label, sub]) => (
                <label key={v} className="ev-radio">
                  <input
                    type="radio"
                    name="ev-visibility"
                    checked={visibility === v}
                    onChange={() => setVisibility(v)}
                  />
                  {label} <small>({sub})</small>
                </label>
              ))}
            </div>
          </Field>

          {!initial && (
            <label className="ev-check">
              <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
              Lưu nháp, chưa công bố
            </label>
          )}

          {error && (
            <p className="alert alert--error" role="alert">
              {error}
            </p>
          )}
        </div>

        {missing.length > 0 && (
          <p className="field__hint ev-modal__missing" role="status">
            Còn thiếu: {missing.join(', ')}
          </p>
        )}
        <div className="ev-modal__foot">
          <button type="button" className="btn btn--outline ev-modal__btn" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            className="btn btn--primary ev-modal__btn"
            disabled={!ready || busy}
          >
            {busy ? 'Đang lưu…' : initial ? 'Lưu' : 'Tạo'}
          </button>
        </div>
      </form>
    </div>
  );
}
