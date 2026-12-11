import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { artworksApi } from '../artworks/artworks-api';
import type { Artwork } from '../artworks/types';
import { errorText } from '../events/event-utils';
import { AudienceInviteModal } from './AudienceInviteModal';
import { crmApi } from './crm-api';
import type { Invitee, PrivateView } from './types';
import { CrmModal, Field, ModalButtons } from './ui';

/** "2026-12-31T16:59:00.000Z" → "2026-12-31" theo giờ máy (cho ô date). */
const toDateInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Tạo / sửa phòng xem: tác phẩm (kể cả nháp), mô tả, hạn, giới hạn lượt, mật khẩu, giá. */
export function PrivateViewModal({
  view,
  onClose,
  onSaved,
}: {
  view: PrivateView | null;
  onClose: () => void;
  onSaved: (v: PrivateView) => void;
}) {
  const [title, setTitle] = useState(view?.title ?? '');
  const [description, setDescription] = useState(view?.description ?? '');
  const [picked, setPicked] = useState<string[]>(view?.artworks.map((a) => a.artworkId) ?? []);
  const [mine, setMine] = useState<Artwork[] | null>(null);
  const [expires, setExpires] = useState(toDateInput(view?.expiresAt ?? null));
  const [maxViews, setMaxViews] = useState(view?.maxViews ? String(view.maxViews) : '');
  const [showPrices, setShowPrices] = useState(view?.showPrices ?? true);
  const [allowPurchase, setAllowPurchase] = useState(view?.allowPurchase ?? true);
  const [passwordMode, setPasswordMode] = useState<'keep' | 'none' | 'set'>(
    view?.hasPassword ? 'keep' : 'none',
  );
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    artworksApi.listMine({ status: 'all', pageSize: 50 }, ctrl.signal).then(
      (r) => setMine(r.items.filter((a) => a.status !== 'archived')),
      (e: unknown) => {
        if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được tác phẩm'));
      },
    );
    return () => ctrl.abort();
  }, []);

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function save() {
    setError(null);
    if (passwordMode === 'set' && password.length < 4) {
      setError('Mật khẩu tối thiểu 4 ký tự');
      return;
    }
    let expiresAt: string | null = null;
    if (expires) {
      const end = new Date(`${expires}T23:59:59`);
      if (end.getTime() <= Date.now()) {
        setError('Ngày hết hạn phải ở tương lai');
        return;
      }
      expiresAt = end.toISOString();
    }
    setBusy(true);
    try {
      const notes = new Map(view?.artworks.map((a) => [a.artworkId, a.note]) ?? []);
      onSaved(
        await crmApi.savePrivateView(view?.id ?? null, {
          title: title.trim(),
          description: description.trim() || null,
          artworks: picked.map((artworkId) => ({ artworkId, note: notes.get(artworkId) ?? null })),
          expiresAt,
          maxViews: maxViews ? Number(maxViews) : null,
          showPrices,
          allowPurchase,
          ...(passwordMode === 'keep'
            ? {}
            : { password: passwordMode === 'set' ? password : null }),
        }),
      );
    } catch (e) {
      setError(errorText(e, 'Không lưu được'));
      setBusy(false);
    }
  }

  return (
    <CrmModal
      title={view ? 'Sửa phòng xem' : 'Tạo phòng xem riêng'}
      wide
      onClose={onClose}
      onSubmit={() => void save()}
      foot={
        <ModalButtons
          onCancel={onClose}
          busy={busy}
          label={view ? 'Lưu' : 'Tạo phòng xem'}
          disabled={!title.trim() || picked.length === 0}
        />
      }
    >
      <Field label="Tên phòng xem" required htmlFor="pv-title">
        <input
          id="pv-title"
          className="ev-input ev-input--pill"
          value={title}
          maxLength={255}
          placeholder="VD: Xem trước bộ sưu tập Thu"
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label="Lời nhắn cho khách" htmlFor="pv-desc">
        <textarea
          id="pv-desc"
          className="ev-input ev-input--area"
          rows={3}
          maxLength={5000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <Field
        label={`Tác phẩm (${picked.length})`}
        required
        hint="Thứ tự hiển thị theo thứ tự bạn chọn. Có thể chọn cả bản nháp để khách xem trước."
      >
        {!mine ? (
          <p className="field__hint">Đang tải…</p>
        ) : mine.length === 0 ? (
          <p className="field__hint">
            Bạn chưa có tác phẩm. <Link to="/studio/artworks/new">Đăng tác phẩm</Link>
          </p>
        ) : (
          <ul className="art-picker">
            {mine.map((a) => {
              const idx = picked.indexOf(a.id);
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
                  <span className="art-picker__title">
                    {a.title}
                    {a.status === 'draft' && <small className="ev-muted"> · nháp</small>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Field>
      <div className="ev-grid">
        <Field label="Hết hạn" htmlFor="pv-exp" hint="Bỏ trống = không hết hạn">
          <input
            id="pv-exp"
            type="date"
            className="ev-input ev-input--pill"
            value={expires}
            onChange={(e) => setExpires(e.target.value)}
          />
        </Field>
        <Field label="Giới hạn lượt xem" htmlFor="pv-max" hint="Bỏ trống = không giới hạn">
          <input
            id="pv-max"
            type="number"
            min={1}
            className="ev-input ev-input--pill"
            value={maxViews}
            onChange={(e) => setMaxViews(e.target.value)}
          />
        </Field>
      </div>
      <Field label="Mật khẩu">
        <div className="ev-radios">
          {view?.hasPassword && (
            <label className="ev-radio">
              <input
                type="radio"
                checked={passwordMode === 'keep'}
                onChange={() => setPasswordMode('keep')}
              />
              Giữ mật khẩu cũ
            </label>
          )}
          <label className="ev-radio">
            <input
              type="radio"
              checked={passwordMode === 'none'}
              onChange={() => setPasswordMode('none')}
            />
            Không cần mật khẩu
          </label>
          <label className="ev-radio">
            <input
              type="radio"
              checked={passwordMode === 'set'}
              onChange={() => setPasswordMode('set')}
            />
            {view?.hasPassword ? 'Đặt mật khẩu mới' : 'Đặt mật khẩu'}
          </label>
        </div>
        {passwordMode === 'set' && (
          <input
            type="text"
            className="ev-input ev-input--pill"
            aria-label="Mật khẩu mới"
            autoComplete="off"
            minLength={4}
            maxLength={100}
            value={password}
            placeholder="Gửi riêng mật khẩu này cho khách"
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </Field>
      <div className="ev-stack">
        <label className="ev-check">
          <input
            type="checkbox"
            checked={showPrices}
            onChange={(e) => setShowPrices(e.target.checked)}
          />
          Hiện giá tác phẩm
        </label>
        <label className="ev-check">
          <input
            type="checkbox"
            checked={allowPurchase}
            onChange={(e) => setAllowPurchase(e.target.checked)}
          />
          Cho khách mua tác phẩm đang bán ngay từ phòng xem
        </label>
      </div>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}

/** Mời khách xem riêng (modal mời dùng chung, gửi qua API phòng xem). */
export function InviteModal({
  view,
  already,
  onClose,
  onDone,
}: {
  view: PrivateView;
  already: Set<string>;
  onClose: () => void;
  onDone: (invitees: Invitee[]) => void;
}) {
  const loadPreview = useCallback(
    (signal: AbortSignal) => crmApi.invitePreview(view.id, signal),
    [view.id],
  );
  return (
    <AudienceInviteModal
      title="Mời khách xem riêng"
      already={already}
      onClose={onClose}
      loadPreview={loadPreview}
      onSend={async (s) => {
        const r = await crmApi.invite(view.id, {
          contactIds: s.contactIds,
          segmentIds: s.segmentIds,
          emails: s.emails,
          ...(s.allContacts ? { allContacts: true } : {}),
        });
        onDone(r.invitees);
      }}
    />
  );
}
