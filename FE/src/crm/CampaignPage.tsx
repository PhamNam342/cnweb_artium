import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { formatDateTime } from '../commerce/labels';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { errorText } from '../events/event-utils';
import { crmApi } from './crm-api';
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_TONE,
  RECIPIENT_STATUS_LABEL,
  campaignWhen,
  rate,
} from './labels';
import type { Campaign, Page, Recipient, RecipientStatus, Segment } from './types';
import { Badge, CrmModal, Field, ModalButtons, PageHead, Pager, SortHead, Tabs } from './ui';

/**
 * /studio/campaigns/:id — chi tiết chiến dịch theo bố cục Figma "Upcoming Events – Viewing my own event":
 * thẻ nội dung bên trái, cột phải có thẻ "Quản lý" (nút viền + menu ⋯) và thẻ số liệu.
 */
export function CampaignPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [c, setCampaign] = useState<Campaign | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.campaign(id, ctrl.signal).then(setCampaign, (e: unknown) => {
      if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được chiến dịch'));
    });
    return () => ctrl.abort();
  }, [id]);

  // Đang hẹn / đang gửi: làm mới mỗi 10 giây
  const live = c?.status === 'scheduled' || c?.status === 'sending';
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => crmApi.campaign(id).then(setCampaign, () => undefined), 10_000);
    return () => clearInterval(t);
  }, [live, id]);

  async function run(fn: () => Promise<Campaign | void>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await fn();
      if (r) setCampaign(r);
    } catch (e) {
      setError(errorText(e, 'Không thực hiện được'));
    } finally {
      setBusy(false);
    }
  }

  const crumbs = [
    { label: 'Email marketing', to: '/studio/campaigns' },
    { label: c?.name ?? 'Chiến dịch' },
  ];
  if (!c) {
    return (
      <div className="crm-page">
        <PageHead crumbs={crumbs} />
        {error ? (
          <p className="alert alert--error">{error}</p>
        ) : (
          <p className="field__hint">Đang tải…</p>
        )}
      </div>
    );
  }

  const audience = c.segments.length ? c.segments.map((s) => s.name).join(', ') : 'Tất cả khách';
  return (
    <div className="crm-page">
      <PageHead crumbs={crumbs} />
      <div className="ev-detail">
        <article className="ev-panel ev-panel--main">
          <div className="ev-labels">
            <Badge tone={CAMPAIGN_TONE[c.status]}>{CAMPAIGN_STATUS_LABEL[c.status]}</Badge>
            <span className="ev-label ev-label--type">Email</span>
          </div>
          <h1 className="ev-detail__title">{c.name}</h1>
          <ul className="ev-facts">
            <li>
              <Icon name="envelope" size={20} aria-hidden />
              <span className="sr-only">Tiêu đề: </span>
              {c.subject}
            </li>
            <li>
              <Icon name="userGroup" size={20} aria-hidden />
              <span>
                Gửi tới {audience}
                {c.status !== 'draft' && c.status !== 'scheduled' && (
                  <em> ({c.recipientCount} người)</em>
                )}
              </span>
            </li>
            <li>
              <Icon name="clock" size={20} aria-hidden />
              {campaignWhen(c)}
            </li>
          </ul>
          <div className="ev-block">
            <p className="ev-block__label">Nội dung email</p>
            <iframe
              className="crm-preview"
              title="Xem trước email"
              sandbox=""
              srcDoc={`<!doctype html><meta charset="utf-8"><body style="margin:0;padding:16px;font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.6;color:#191414">${c.bodyHtml}</body>`}
            />
          </div>
        </article>

        <aside className="ev-detail__side">
          <section className="ev-panel">
            <h2 className="ev-panel__title">Quản lý</h2>
            <div className="ev-actions">
              {c.status === 'draft' && (
                <>
                  <button
                    type="button"
                    className="ev-btn ev-btn--grow"
                    onClick={() => setEditing(true)}
                  >
                    <Icon name="edit" size={20} aria-hidden /> Sửa
                  </button>
                  <button
                    type="button"
                    className="ev-btn ev-btn--grow ev-btn--primary"
                    disabled={busy}
                    onClick={() => setSending(true)}
                  >
                    <Icon name="envelope" size={20} aria-hidden /> Gửi
                  </button>
                </>
              )}
              {c.status === 'scheduled' && (
                <button
                  type="button"
                  className="ev-btn ev-btn--grow"
                  disabled={busy}
                  onClick={() => void run(() => crmApi.unschedule(c.id))}
                >
                  <Icon name="edit" size={20} aria-hidden /> Hủy hẹn giờ để sửa
                </button>
              )}
              {c.status === 'sending' && (
                <button
                  type="button"
                  className="ev-btn ev-btn--grow crm-danger"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => crmApi.cancelCampaign(c.id),
                      'Dừng gửi? Những người chưa nhận sẽ không nhận nữa.',
                    )
                  }
                >
                  <Icon name="close" size={20} aria-hidden /> Dừng gửi
                </button>
              )}
              {(c.status === 'sent' || c.status === 'cancelled') && (
                <button
                  type="button"
                  className="ev-btn ev-btn--grow"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const copy = await crmApi.duplicate(c.id);
                      navigate(`/studio/campaigns/${copy.id}`);
                    })
                  }
                >
                  Nhân bản thành nháp mới
                </button>
              )}
              <div className="ev-more">
                <Menu label={`Tùy chọn chiến dịch ${c.name}`}>
                  {(close) => (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu__item"
                        onClick={() => {
                          close();
                          void run(async () => {
                            const r = await crmApi.sendTest(c.id);
                            setNotice(`Đã gửi email thử tới ${r.to}.`);
                          });
                        }}
                      >
                        <Icon name="envelope" size={18} /> Gửi thử cho tôi
                      </button>
                      {c.status !== 'sent' && c.status !== 'cancelled' && (
                        <button
                          type="button"
                          role="menuitem"
                          className="menu__item"
                          onClick={() => {
                            close();
                            void run(async () => {
                              const copy = await crmApi.duplicate(c.id);
                              navigate(`/studio/campaigns/${copy.id}`);
                            });
                          }}
                        >
                          <Icon name="plus" size={18} /> Nhân bản
                        </button>
                      )}
                      {c.status === 'scheduled' && (
                        <button
                          type="button"
                          role="menuitem"
                          className="menu__item menu__item--danger"
                          onClick={() => {
                            close();
                            void run(() => crmApi.cancelCampaign(c.id), 'Hủy chiến dịch này?');
                          }}
                        >
                          <Icon name="close" size={18} /> Hủy chiến dịch
                        </button>
                      )}
                      {(c.status === 'draft' || c.status === 'cancelled') && (
                        <button
                          type="button"
                          role="menuitem"
                          className="menu__item menu__item--danger"
                          onClick={() => {
                            close();
                            void run(async () => {
                              await crmApi.removeCampaign(c.id);
                              navigate('/studio/campaigns');
                            }, `Xóa chiến dịch "${c.name}"?`);
                          }}
                        >
                          <Icon name="trash" size={18} /> Xóa
                        </button>
                      )}
                    </>
                  )}
                </Menu>
              </div>
            </div>
            {c.status === 'scheduled' && c.scheduledAt && (
              <p className="crm-panel-note">
                Sẽ gửi lúc {formatDateTime(c.scheduledAt)}. Danh sách người nhận được chốt lúc gửi.
              </p>
            )}
            {notice && (
              <p className="alert alert--success crm-panel-note" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="alert alert--error crm-panel-note" role="alert">
                {error}
              </p>
            )}
          </section>

          <section className="ev-panel">
            <h2 className="ev-panel__title">Kết quả</h2>
            <div className="ev-stats">
              <div className="ev-stat">
                <strong>
                  {c.status === 'sending' ? `${c.sentCount}/${c.recipientCount}` : c.sentCount}
                </strong>
                <span>Đã gửi{c.failedCount > 0 && ` · ${c.failedCount} lỗi`}</span>
              </div>
              <div className="ev-stat">
                <strong>{rate(c.openedCount, c.sentCount)}</strong>
                <span>Mở ({c.openedCount})</span>
              </div>
              <div className="ev-stat">
                <strong>{rate(c.clickedCount, c.sentCount)}</strong>
                <span>Click ({c.clickedCount})</span>
              </div>
            </div>
          </section>
        </aside>
      </div>

      {c.status !== 'draft' && c.status !== 'scheduled' && <RecipientsSection campaign={c} />}

      {editing && (
        <CampaignFormModal
          campaign={c}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setCampaign(saved);
            setEditing(false);
          }}
        />
      )}
      {sending && (
        <ScheduleModal
          campaign={c}
          onClose={() => setSending(false)}
          onDone={(saved) => {
            setSending(false);
            setCampaign(saved);
          }}
        />
      )}
    </div>
  );
}

const RECIPIENT_TABS: (RecipientStatus | 'all')[] = ['all', 'sent', 'pending', 'failed'];

/** Người nhận (bảng kiểu Figma "Guest list / invited": cột trạng thái + mở + click). */
function RecipientsSection({ campaign: c }: { campaign: Campaign }) {
  const [tab, setTab] = useState<RecipientStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Page<Recipient> | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi
      .recipients(c.id, tab === 'all' ? undefined : tab, page, ctrl.signal)
      .then(setRows, () => undefined);
    return () => ctrl.abort();
  }, [c.id, tab, page, c.sentCount, c.status]);

  return (
    <section className="crm-card">
      <header className="crm-card__head">
        <h2 className="crm-card__title">Người nhận</h2>
      </header>
      <div className="crm-toolbar">
        <Tabs
          label="Lọc người nhận"
          value={tab}
          tabs={RECIPIENT_TABS.map((t) => ({
            id: t,
            label: t === 'all' ? 'Tất cả' : RECIPIENT_STATUS_LABEL[t],
          }))}
          onChange={(t) => {
            setTab(t);
            setPage(1);
          }}
        />
      </div>
      {!rows ? (
        <p className="field__hint crm-pad">Đang tải…</p>
      ) : rows.items.length === 0 ? (
        <div className="ev-empty">
          <p className="ev-empty__title">Không có người nhận trong mục này</p>
        </div>
      ) : (
        <div className="crm-table crm-table--recipients" role="table" aria-label="Người nhận">
          <div className="crm-table__head" role="row">
            <SortHead label="Tên" />
            <SortHead label="Email" />
            <SortHead label="Trạng thái" />
            <SortHead label="Mở" />
            <SortHead label="Click" />
          </div>
          {rows.items.map((r) => (
            <div key={r.id} className="crm-table__row" role="row">
              <span role="cell" className="crm-cell-name">
                <span className="crm-name">{r.fullName ?? '—'}</span>
              </span>
              <span role="cell" className="crm-ellipsis">
                {r.email}
              </span>
              <span role="cell" title={r.error ?? undefined}>
                <span
                  className="crm-status"
                  data-tone={
                    r.status === 'sent' ? 'ok' : r.status === 'pending' ? 'muted' : 'danger'
                  }
                >
                  {RECIPIENT_STATUS_LABEL[r.status]}
                </span>
              </span>
              <span role="cell">{r.openedAt ? formatDateTime(r.openedAt) : '—'}</span>
              <span role="cell">{r.clickedAt ? formatDateTime(r.clickedAt) : '—'}</span>
            </div>
          ))}
        </div>
      )}
      {rows && <Pager page={page} pageSize={50} total={rows.total} onPage={setPage} />}
    </section>
  );
}

/**
 * Tạo / sửa chiến dịch nháp (modal theo Figma "Create Event Modal"). Người nhận chọn bằng danh sách
 * thả xuống giống "Invite to Event Modal": tất cả khách hoặc từng nhóm.
 */
export function CampaignFormModal({
  campaign,
  onClose,
  onSaved,
}: {
  campaign: Campaign | null;
  onClose: () => void;
  onSaved: (c: Campaign) => void;
}) {
  const [name, setName] = useState(campaign?.name ?? '');
  const [subject, setSubject] = useState(campaign?.subject ?? '');
  const [body, setBody] = useState(campaign?.body ?? '');
  const [segmentIds, setSegmentIds] = useState<string[]>(campaign?.segments.map((s) => s.id) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await crmApi.saveCampaign(campaign?.id ?? null, {
          name: name.trim(),
          subject: subject.trim(),
          body,
          segmentIds,
        }),
      );
    } catch (e) {
      setError(errorText(e, 'Không lưu được'));
      setBusy(false);
    }
  }

  return (
    <CrmModal
      title={campaign ? 'Sửa chiến dịch' : 'Tạo chiến dịch'}
      onClose={onClose}
      onSubmit={() => void save()}
      foot={
        <ModalButtons
          onCancel={onClose}
          busy={busy}
          label={campaign ? 'Lưu' : 'Lưu nháp'}
          disabled={!name.trim() || !subject.trim() || !body.trim()}
        />
      }
    >
      <Field label="Tên chiến dịch" required htmlFor="cp-name" hint="Chỉ bạn thấy tên này.">
        <input
          id="cp-name"
          className="ev-input ev-input--pill"
          value={name}
          maxLength={255}
          placeholder="VD: Ra mắt bộ sưu tập Thu 2026"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Tiêu đề email" required htmlFor="cp-subject">
        <input
          id="cp-subject"
          className="ev-input ev-input--pill"
          value={subject}
          maxLength={255}
          placeholder="Khách thấy dòng này trong hộp thư"
          onChange={(e) => setSubject(e.target.value)}
        />
      </Field>
      <Field label="Người nhận" required>
        <AudiencePicker value={segmentIds} onChange={setSegmentIds} />
      </Field>
      <Field
        label="Nội dung"
        required
        htmlFor="cp-body"
        hint="Dòng trống để tách đoạn, dán link sẽ tự thành link bấm được. Cuối email tự có link hủy đăng ký."
      >
        <textarea
          id="cp-body"
          className="ev-input ev-input--area"
          rows={9}
          maxLength={20000}
          value={body}
          placeholder={'Chào bạn,\n\nMình vừa hoàn thành loạt tranh mới…\n\nXem tại: https://…'}
          onChange={(e) => setBody(e.target.value)}
        />
      </Field>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}

/**
 * Chọn nhóm người nhận: ô tìm + danh sách thả xuống có ô tích ("Tất cả khách", từng nhóm),
 * dưới là "Tổng người nhận" — giống phần chọn trong Figma "Invite to Event Modal".
 */
function AudiencePicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [segments, setSegments] = useState<Segment[] | null>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [counted, setCounted] = useState<{ key: string; count: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const key = value.join(',');
  const count = counted?.key === key ? counted.count : null;

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.segments(ctrl.signal).then(setSegments, () => setSegments([]));
    return () => ctrl.abort();
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.audience(value, ctrl.signal).then(
      (r) => setCounted({ key: value.join(','), count: r.count }),
      () => undefined,
    );
    return () => ctrl.abort();
  }, [value]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const shown = useMemo(
    () => (segments ?? []).filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase())),
    [segments, q],
  );
  const picked = (segments ?? []).filter((s) => value.includes(s.id));
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="crm-picker" ref={ref}>
      <div className="crm-picker__box">
        <div className="crm-picker__field">
          <label className="crm-picker__search" data-open={open || undefined}>
            <Icon name="search" size={18} aria-hidden />
            <input
              type="search"
              aria-label="Tìm nhóm khách"
              placeholder="Tìm nhóm khách"
              value={q}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                setQ(e.target.value);
                setOpen(true);
              }}
            />
          </label>
          {open && (
            <div className="crm-picker__list" role="listbox" aria-label="Người nhận">
              <label className="crm-picker__item">
                <input
                  type="checkbox"
                  className="crm-check"
                  checked={value.length === 0}
                  onChange={() => onChange([])}
                />
                <span className="crm-picker__name">Tất cả khách</span>
                <span className="crm-picker__meta">đang nhận email</span>
              </label>
              {segments === null ? (
                <p className="crm-picker__empty">Đang tải nhóm…</p>
              ) : shown.length === 0 ? (
                <p className="crm-picker__empty">
                  {segments.length ? 'Không có nhóm phù hợp' : 'Chưa có nhóm khách nào'}
                </p>
              ) : (
                shown.map((s) => (
                  <label key={s.id} className="crm-picker__item">
                    <input
                      type="checkbox"
                      className="crm-check"
                      checked={value.includes(s.id)}
                      onChange={() => toggle(s.id)}
                    />
                    <span className="crm-picker__name">{s.name}</span>
                    <span className="crm-picker__meta">{s.memberCount} khách</span>
                  </label>
                ))
              )}
            </div>
          )}
        </div>
        {picked.length > 0 && (
          <div className="crm-chips">
            {picked.map((s) => (
              <span key={s.id} className="crm-chip">
                {s.name}
                <button type="button" aria-label={`Bỏ ${s.name}`} onClick={() => toggle(s.id)}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <p className="crm-picker__total" role="status">
          Tổng người nhận: <strong>{count ?? '…'}</strong> khách
        </p>
      </div>
    </div>
  );
}

/** Chọn gửi ngay hoặc hẹn giờ (giờ máy người dùng). */
function ScheduleModal({
  campaign,
  onClose,
  onDone,
}: {
  campaign: Campaign;
  onClose: () => void;
  onDone: (c: Campaign) => void;
}) {
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [audience, setAudience] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi
      .audience(
        campaign.segments.map((s) => s.id),
        ctrl.signal,
      )
      .then(
        (r) => setAudience(r.count),
        () => undefined,
      );
    return () => ctrl.abort();
  }, [campaign.segments]);

  async function submit() {
    setError(null);
    let at: string | null = null;
    if (mode === 'later') {
      const d = new Date(`${date}T${time}`);
      if (!date || Number.isNaN(d.getTime())) return setError('Chọn ngày giờ gửi');
      if (d.getTime() < Date.now()) return setError('Thời gian hẹn đã qua');
      at = d.toISOString();
    }
    setBusy(true);
    try {
      onDone(await crmApi.schedule(campaign.id, at));
    } catch (e) {
      setError(errorText(e, 'Không gửi được'));
      setBusy(false);
    }
  }

  return (
    <CrmModal
      title="Gửi chiến dịch"
      desc={
        audience !== null
          ? `"${campaign.subject}" sẽ gửi tới ${audience} khách. Sau khi gửi không sửa được nội dung.`
          : undefined
      }
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={
        <ModalButtons
          onCancel={onClose}
          busy={busy}
          busyLabel="Đang xử lý…"
          label={mode === 'now' ? 'Gửi ngay' : 'Hẹn giờ'}
          disabled={audience === 0}
        />
      }
    >
      <div className="ev-radios">
        <label className="ev-radio">
          <input type="radio" checked={mode === 'now'} onChange={() => setMode('now')} />
          Gửi ngay
        </label>
        <label className="ev-radio">
          <input type="radio" checked={mode === 'later'} onChange={() => setMode('later')} />
          Hẹn giờ
        </label>
      </div>
      {mode === 'later' && (
        <div className="ev-grid">
          <Field label="Ngày" required htmlFor="sc-date">
            <input
              id="sc-date"
              type="date"
              className="ev-input ev-input--pill"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="Giờ" required htmlFor="sc-time">
            <input
              id="sc-time"
              type="time"
              className="ev-input ev-input--pill"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </Field>
        </div>
      )}
      {audience === 0 && (
        <p className="alert alert--error" role="alert">
          Chưa có người nhận (khách đang nhận email) — hãy sửa phần người nhận.
        </p>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}
