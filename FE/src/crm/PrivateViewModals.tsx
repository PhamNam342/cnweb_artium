import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { artworksApi } from '../artworks/artworks-api';
import type { Artwork } from '../artworks/types';
import { Icon } from '../components/Icon';
import { errorText } from '../events/event-utils';
import { crmApi } from './crm-api';
import type { Contact, Invitee, PrivateView, Segment } from './types';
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

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Mời khách xem riêng — đúng theo Figma "Invite to Event Modal" (800px): một ô tìm khách / nhóm / email,
 * bấm vào thì thả danh sách có ô tích ("Chọn tất cả khách", "Chọn tất cả nhóm", từng nhóm, từng khách),
 * gõ email chưa có thì hiện "Thêm “email”". Dưới ô là "Tổng người nhận", chân có "Xem trước email" + Hủy / Gửi.
 */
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
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [totalContacts, setTotalContacts] = useState(0);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [pickedContacts, setPickedContacts] = useState<Map<string, Contact>>(new Map());
  const [pickedSegments, setPickedSegments] = useState<Set<string>>(new Set());
  const [allContacts, setAllContacts] = useState(false);
  const [emails, setEmails] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  // Khách đang nhận email: 50 người chi tiêu nhiều nhất, hoặc theo từ khóa
  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.contacts({ q: search, status: 'active', sort: 'spent', pageSize: 50 }, ctrl.signal).then(
      (r) => {
        setContacts(r.items);
        if (!search) setTotalContacts(r.total);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được danh bạ'));
      },
    );
    return () => ctrl.abort();
  }, [search]);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.segments(ctrl.signal).then(setSegments, () => undefined);
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const term = q.trim().toLowerCase();
  const shownSegments = useMemo(
    () => segments.filter((s) => !term || s.name.toLowerCase().includes(term)),
    [segments, term],
  );
  const shownContacts = contacts ?? [];
  const groupTotal = segments.reduce((n, s) => n + s.memberCount, 0);
  const allGroups = segments.length > 0 && segments.every((s) => pickedSegments.has(s.id));
  const canAddEmail =
    EMAIL.test(term) &&
    !emails.includes(term) &&
    !already.has(term) &&
    !shownContacts.some((c) => c.email === term);

  const toggleContact = (c: Contact) =>
    setPickedContacts((m) => {
      const n = new Map(m);
      if (n.has(c.id)) n.delete(c.id);
      else n.set(c.id, c);
      return n;
    });
  const toggleSegment = (id: string) =>
    setPickedSegments((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const addEmail = () => {
    setEmails((l) => [...l, term]);
    setQ('');
  };

  // Ước lượng (nhóm có thể trùng khách): server bỏ trùng khi gửi
  const total = allContacts
    ? totalContacts + emails.length
    : pickedContacts.size +
      segments.filter((s) => pickedSegments.has(s.id)).reduce((n, s) => n + s.memberCount, 0) +
      emails.length;
  const approx = !allContacts && pickedSegments.size > 0;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await crmApi.invite(view.id, {
        contactIds: allContacts ? [] : [...pickedContacts.keys()],
        segmentIds: allContacts ? [] : [...pickedSegments],
        emails,
        ...(allContacts ? { allContacts: true } : {}),
      });
      onDone(r.invitees);
    } catch (e) {
      setError(errorText(e, 'Không gửi được lời mời'));
      setBusy(false);
    }
  }

  const chips = [
    ...(allContacts
      ? [
          {
            key: 'all',
            label: `Tất cả khách (${totalContacts})`,
            remove: () => setAllContacts(false),
          },
        ]
      : []),
    ...segments
      .filter((s) => pickedSegments.has(s.id))
      .map((s) => ({
        key: s.id,
        label: `${s.name} (${s.memberCount})`,
        remove: () => toggleSegment(s.id),
      })),
    ...[...pickedContacts.values()].map((c) => ({
      key: c.id,
      label: c.fullName ?? c.email,
      remove: () => toggleContact(c),
    })),
    ...emails.map((e) => ({
      key: e,
      label: e,
      remove: () => setEmails((l) => l.filter((x) => x !== e)),
    })),
  ];

  return (
    <>
      <CrmModal
        title="Mời khách xem riêng"
        wide
        overflow
        onClose={onClose}
        onSubmit={() => void submit()}
        foot={
          <div className="crm-invite__foot">
            <button
              type="button"
              className="crm-textbtn crm-textbtn--link crm-invite__preview"
              onClick={() => setPreviewing(true)}
            >
              Xem trước email
            </button>
            <div className="crm-invite__btns">
              <ModalButtons
                onCancel={onClose}
                busy={busy}
                busyLabel="Đang gửi…"
                label="Gửi"
                disabled={total === 0}
              />
            </div>
          </div>
        }
      >
        <div className="crm-invite" ref={boxRef}>
          <div className="crm-invite__field" data-open={open || undefined}>
            <label className="crm-invite__search">
              <Icon name="search" size={18} aria-hidden />
              <input
                type="search"
                aria-label="Tìm khách"
                placeholder="Gõ để tìm email khách, nhóm khách, hoặc thêm email mới"
                value={q}
                onFocus={() => setOpen(true)}
                onChange={(e) => {
                  setQ(e.target.value);
                  setOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (canAddEmail) addEmail();
                  }
                }}
              />
            </label>
            {open && (
              <div className="crm-invite__list" role="listbox" aria-label="Chọn người nhận">
                {canAddEmail ? (
                  <button type="button" className="crm-invite__add" onClick={addEmail}>
                    Thêm “{term}”
                  </button>
                ) : (
                  <>
                    {!term && (
                      <>
                        <label className="crm-invite__item">
                          <input
                            type="checkbox"
                            className="crm-check"
                            checked={allContacts}
                            onChange={(e) => setAllContacts(e.target.checked)}
                          />
                          <span className="crm-invite__name">Chọn tất cả khách</span>
                          <span className="crm-invite__meta">{totalContacts} khách</span>
                        </label>
                        {segments.length > 0 && (
                          <label className="crm-invite__item">
                            <input
                              type="checkbox"
                              className="crm-check"
                              checked={allGroups}
                              disabled={allContacts}
                              onChange={(e) =>
                                setPickedSegments(
                                  e.target.checked ? new Set(segments.map((s) => s.id)) : new Set(),
                                )
                              }
                            />
                            <span className="crm-invite__name">Chọn tất cả nhóm</span>
                            <span className="crm-invite__meta">{groupTotal} khách</span>
                          </label>
                        )}
                      </>
                    )}
                    {shownSegments.map((s) => (
                      <label key={s.id} className="crm-invite__item">
                        <input
                          type="checkbox"
                          className="crm-check"
                          checked={allContacts || pickedSegments.has(s.id)}
                          disabled={allContacts || s.memberCount === 0}
                          onChange={() => toggleSegment(s.id)}
                        />
                        <span className="crm-invite__name">{s.name}</span>
                        <span className="crm-invite__meta">{s.memberCount} khách</span>
                      </label>
                    ))}
                    {shownContacts.map((c) => {
                      const done = already.has(c.email);
                      return (
                        <label
                          key={c.id}
                          className="crm-invite__item"
                          data-disabled={done || undefined}
                        >
                          <input
                            type="checkbox"
                            className="crm-check"
                            checked={done || allContacts || pickedContacts.has(c.id)}
                            disabled={done || allContacts}
                            onChange={() => toggleContact(c)}
                          />
                          <span className="crm-invite__name">{c.fullName ?? c.email}</span>
                          <span className="crm-invite__meta">{done ? 'đã mời' : c.email}</span>
                        </label>
                      );
                    })}
                    {contacts !== null &&
                      shownContacts.length === 0 &&
                      shownSegments.length === 0 && (
                        <p className="crm-invite__empty">
                          Không tìm thấy. Gõ đủ địa chỉ email để thêm người ngoài danh bạ.
                        </p>
                      )}
                  </>
                )}
              </div>
            )}
          </div>
          {chips.length > 0 && (
            <div className="crm-chips">
              {chips.map((c) => (
                <span key={c.key} className="crm-chip">
                  {c.label}
                  <button type="button" aria-label={`Bỏ ${c.label}`} onClick={c.remove}>
                    <Icon name="close" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <p className="crm-invite__total" role="status">
            Tổng người nhận: <strong>{approx ? `~${total}` : total}</strong> khách
          </p>
        </div>
        {error && (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        )}
      </CrmModal>
      {previewing && <EmailPreviewModal viewId={view.id} onClose={() => setPreviewing(false)} />}
    </>
  );
}

/** Xem trước email mời (HTML do server dựng, giống hệt email khách nhận). */
function EmailPreviewModal({ viewId, onClose }: { viewId: string; onClose: () => void }) {
  const [data, setData] = useState<{ subject: string; html: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.invitePreview(viewId, ctrl.signal).then(setData, (e: unknown) => {
      if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được bản xem trước'));
    });
    return () => ctrl.abort();
  }, [viewId]);
  return (
    <CrmModal
      title="Xem trước email"
      desc={data ? `Tiêu đề: ${data.subject}` : undefined}
      wide
      onClose={onClose}
      foot={
        <button type="button" className="btn btn--outline ev-modal__btn" onClick={onClose}>
          Đóng
        </button>
      }
    >
      {error ? (
        <p className="alert alert--error">{error}</p>
      ) : !data ? (
        <p className="field__hint">Đang tải…</p>
      ) : (
        <iframe className="crm-email-frame" title="Email mời" sandbox="" srcDoc={data.html} />
      )}
    </CrmModal>
  );
}
