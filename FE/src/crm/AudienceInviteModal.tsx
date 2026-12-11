import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { errorText } from '../events/event-utils';
import { crmApi } from './crm-api';
import type { Contact, Segment } from './types';
import { CrmModal, ModalButtons } from './ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lựa chọn người nhận trong modal mời. */
export interface AudienceSelection {
  contactIds: string[];
  segmentIds: string[];
  emails: string[];
  allContacts: boolean;
}

export type PreviewLoader = (signal: AbortSignal) => Promise<{ subject: string; html: string }>;

/**
 * Modal mời theo Figma "Invite to Event Modal" (800px), dùng chung cho phòng xem riêng và sự kiện:
 * một ô tìm khách / nhóm / email, bấm vào thì thả danh sách có ô tích ("Chọn tất cả khách",
 * "Chọn tất cả nhóm", từng nhóm, từng khách), gõ email chưa có thì hiện "Thêm “email”".
 * Dưới ô là "Tổng người nhận", chân có "Xem trước email" + Hủy / Gửi.
 */
export function AudienceInviteModal({
  title,
  already,
  onClose,
  onSend,
  loadPreview,
}: {
  title: string;
  /** Email đã mời (hiện "đã mời", không chọn lại). */
  already: Set<string>;
  onClose: () => void;
  /** Gửi lời mời; lỗi ném ra sẽ hiện trong modal. */
  onSend: (selection: AudienceSelection) => Promise<void>;
  loadPreview: PreviewLoader;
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
      await onSend({
        contactIds: allContacts ? [] : [...pickedContacts.keys()],
        segmentIds: allContacts ? [] : [...pickedSegments],
        emails,
        allContacts,
      });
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
        title={title}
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
      {previewing && <EmailPreviewModal load={loadPreview} onClose={() => setPreviewing(false)} />}
    </>
  );
}

/** Xem trước email mời (HTML do server dựng, giống hệt email khách nhận). */
export function EmailPreviewModal({ load, onClose }: { load: PreviewLoader; onClose: () => void }) {
  const [data, setData] = useState<{ subject: string; html: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal).then(setData, (e: unknown) => {
      if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được bản xem trước'));
    });
    return () => ctrl.abort();
  }, [load]);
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
