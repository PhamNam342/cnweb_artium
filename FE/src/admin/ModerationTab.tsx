import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Page } from '../artworks/types';
import { STATUS_LABEL } from '../artworks/form';
import { formatDateTime } from '../commerce/labels';
import { Icon, type IconName } from '../components/Icon';
import { Badge, CrmModal, Field, ModalButtons, Pager, SearchBox, Tabs } from '../crm/ui';
import { ApiError } from '../lib/api';
import {
  adminUsersApi,
  moderationApi,
  REASON_LABEL,
  RESOLUTION_LABEL,
  TARGET_LABEL,
  type AdminArtwork,
  type ReportGroup,
  type ReportItem,
  type ReportReason,
  type ReportResolution,
  type ReportStatus,
  type ReportTargetType,
} from './admin-api';

type View = 'reports' | 'artworks';

/** Kiểm duyệt: báo cáo vi phạm (gộp theo nội dung) + danh sách tác phẩm để ẩn / hiện lại. */
export function ModerationTab({ onChanged }: { onChanged?: () => void }) {
  const [view, setView] = useState<View>('reports');
  return (
    <div className="admin-overview">
      <Tabs<View>
        label="Mục kiểm duyệt"
        value={view}
        tabs={[
          { id: 'reports', label: 'Báo cáo vi phạm' },
          { id: 'artworks', label: 'Tác phẩm' },
        ]}
        onChange={setView}
      />
      {view === 'reports' ? <ReportsView onChanged={onChanged} /> : <ArtworksView />}
    </div>
  );
}

/* ---------------------------------------------------------------- báo cáo */

const STATUS_TABS: { id: ReportStatus; label: string }[] = [
  { id: 'open', label: 'Đang mở' },
  { id: 'resolved', label: 'Đã xử lý' },
  { id: 'dismissed', label: 'Không vi phạm' },
];

function ReportsView({ onChanged }: { onChanged?: () => void }) {
  const [status, setStatus] = useState<ReportStatus>('open');
  const [type, setType] = useState<ReportTargetType | ''>('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<ReportGroup> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewing, setViewing] = useState<ReportGroup | null>(null);
  const [resolving, setResolving] = useState<ReportGroup | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    moderationApi.reports({ status, targetType: type || undefined, page }, ctrl.signal).then(
      (d) => {
        setData(d);
        setError(null);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được báo cáo');
      },
    );
    return () => ctrl.abort();
  }, [status, type, page, reload]);

  return (
    <section className="crm-card">
      <div className="crm-toolbar">
        <Tabs<ReportStatus>
          label="Trạng thái báo cáo"
          value={status}
          tabs={STATUS_TABS.map((t) => ({
            ...t,
            count: t.id === status && data ? data.total : undefined,
          }))}
          onChange={(s) => {
            setStatus(s);
            setPage(1);
          }}
        />
        <label className="admin-select">
          <span className="sr-only">Loại nội dung</span>
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as ReportTargetType | '');
              setPage(1);
            }}
          >
            <option value="">Mọi loại nội dung</option>
            {(Object.keys(TARGET_LABEL) as ReportTargetType[]).map((t) => (
              <option key={t} value={t}>
                {TARGET_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {notice && (
        <p className="alert alert--info" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        !error && <p className="field__hint crm-pad">Đang tải…</p>
      ) : data.items.length === 0 ? (
        <div className="ev-empty">
          <p className="ev-empty__title">
            {status === 'open' ? 'Không có báo cáo nào đang chờ xử lý' : 'Chưa có báo cáo nào'}
          </p>
        </div>
      ) : (
        <ul className="admin-cards">
          {data.items.map((g) => (
            <li key={`${g.targetType}:${g.targetId}`} className="admin-report">
              <div className="admin-report__thumb">
                {g.target.imageUrl ? (
                  <img src={g.target.imageUrl} alt="" />
                ) : (
                  <Icon name={TARGET_ICON[g.targetType]} size={24} aria-hidden />
                )}
              </div>
              <div className="admin-report__main">
                <span className="admin-report__meta">
                  <Badge tone="muted">{TARGET_LABEL[g.targetType]}</Badge>
                  {g.target.hidden && g.target.exists && (
                    <Badge tone="danger">{g.targetType === 'user' ? 'Đã khóa' : 'Đã ẩn'}</Badge>
                  )}
                  <span className="crm-muted-note">
                    {g.reportCount} báo cáo · gần nhất {formatDateTime(g.lastReportedAt)}
                  </span>
                </span>
                <strong className="admin-report__title">
                  {g.target.url && g.target.exists && !g.target.hidden ? (
                    <Link to={g.target.url} target="_blank">
                      {g.target.title}
                    </Link>
                  ) : (
                    g.target.title
                  )}
                </strong>
                {g.target.owner && g.targetType !== 'user' && (
                  <span className="crm-muted-note">
                    của{' '}
                    <Link to={`/admin/users/${g.target.owner.id}`}>{g.target.owner.fullName}</Link>
                    {!g.target.owner.isActive && ' (tài khoản đã khóa)'}
                  </span>
                )}
                <span className="admin-report__reasons">
                  {(Object.entries(g.reasons) as [ReportReason, number][])
                    .sort((a, b) => b[1] - a[1])
                    .map(([r, n]) => (
                      <span key={r} className="crm-tag">
                        {REASON_LABEL[r]} · {n}
                      </span>
                    ))}
                </span>
                {g.resolution && (
                  <span className="ev-hint">
                    {RESOLUTION_LABEL[g.resolution]}
                    {g.resolvedAt && ` lúc ${formatDateTime(g.resolvedAt)}`}
                    {g.resolutionNote && ` — ${g.resolutionNote}`}
                  </span>
                )}
              </div>
              <div className="admin-report__actions">
                <button type="button" className="ev-btn" onClick={() => setViewing(g)}>
                  Xem báo cáo
                </button>
                {status === 'open' && (
                  <button
                    type="button"
                    className="ev-btn ev-btn--primary"
                    onClick={() => setResolving(g)}
                  >
                    Xử lý
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      {viewing && <ReportsListModal group={viewing} onClose={() => setViewing(null)} />}
      {resolving && (
        <ResolveModal
          group={resolving}
          onClose={() => setResolving(null)}
          onDone={(msg) => {
            setResolving(null);
            setNotice(msg);
            setReload((n) => n + 1);
            onChanged?.();
          }}
        />
      )}
    </section>
  );
}

function ReportsListModal({ group, onClose }: { group: ReportGroup; onClose: () => void }) {
  const [items, setItems] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    moderationApi.reportsFor(group.targetType, group.targetId, ctrl.signal).then(
      (r) => setItems(r.reports),
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được báo cáo');
      },
    );
    return () => ctrl.abort();
  }, [group]);
  return (
    <CrmModal
      title={`Báo cáo về ${TARGET_LABEL[group.targetType].toLowerCase()}`}
      desc={group.target.title}
      onClose={onClose}
      foot={
        <button type="button" className="btn btn--outline ev-modal__btn" onClick={onClose}>
          Đóng
        </button>
      }
    >
      {error && <p className="alert alert--error">{error}</p>}
      {!items ? (
        !error && <p className="field__hint">Đang tải…</p>
      ) : (
        <ul className="admin-history">
          {items.map((r) => (
            <li key={r.id}>
              <span className="admin-history__when">{formatDateTime(r.createdAt)}</span>
              <span>
                <strong>{REASON_LABEL[r.reason]}</strong>
                {r.reporter && <span className="crm-muted-note"> — {r.reporter.fullName}</span>}
                {r.note && <span className="admin-history__note">“{r.note}”</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </CrmModal>
  );
}

const TARGET_ICON: Record<ReportTargetType, IconName> = {
  artwork: 'image',
  event: 'calendar',
  comment: 'comment',
  user: 'user',
};

const HIDE_LABEL: Record<Exclude<ReportTargetType, 'user'>, string> = {
  artwork: 'Ẩn tác phẩm',
  event: 'Ẩn sự kiện',
  comment: 'Gỡ bình luận',
};

/**
 * Xử lý báo cáo: ẩn nội dung / khóa tài khoản chủ nội dung / không vi phạm.
 * Tác phẩm ẩn ở catalog, tài khoản khóa ở identity — rồi mới đóng báo cáo ở social.
 */
function ResolveModal({
  group,
  onClose,
  onDone,
}: {
  group: ReportGroup;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const t = group.targetType;
  const options: { id: ReportResolution; label: string; hint: string }[] = [
    ...(t !== 'user'
      ? [
          {
            id: 'content_hidden' as const,
            label: HIDE_LABEL[t],
            hint: 'Gỡ khỏi trang công khai, báo cho người đăng kèm lý do.',
          },
        ]
      : []),
    ...(group.target.owner
      ? [
          {
            id: 'user_suspended' as const,
            label:
              t === 'user' ? 'Khóa tài khoản' : `Khóa tài khoản ${group.target.owner.fullName}`,
            hint: 'Đăng xuất mọi thiết bị, ẩn mọi tác phẩm / sự kiện của người này.',
          },
        ]
      : []),
    { id: 'no_action', label: 'Không vi phạm', hint: 'Đóng báo cáo, giữ nguyên nội dung.' },
  ];
  const [choice, setChoice] = useState<ReportResolution>(options[0].id);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsNote = choice !== 'no_action';

  async function submit() {
    const reason = note.trim();
    if (needsNote && reason.length < 3) {
      setError('Nhập lý do (tối thiểu 3 ký tự) — người đăng sẽ thấy lý do này');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (choice === 'content_hidden' && t === 'artwork') {
        await moderationApi.moderateArtwork(group.targetId, true, reason);
      }
      if (choice === 'user_suspended' && group.target.owner?.isActive) {
        await adminUsersApi.setStatus(group.target.owner.id, 'suspended', reason);
      }
      const r = await moderationApi.resolve({
        targetType: t,
        targetId: group.targetId,
        resolution: choice,
        ...(reason ? { note: reason } : {}),
      });
      onDone(
        `${RESOLUTION_LABEL[choice]} — đã đóng ${r.resolved} báo cáo và báo cho người báo cáo.`,
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không xử lý được');
      setBusy(false);
    }
  }

  return (
    <CrmModal
      title="Xử lý báo cáo"
      desc={`${TARGET_LABEL[t]}: ${group.target.title}`}
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={<ModalButtons onCancel={onClose} busy={busy} label="Xác nhận" />}
    >
      <fieldset className="admin-radios">
        <legend className="sr-only">Cách xử lý</legend>
        {options.map((o) => (
          <label key={o.id} className="admin-radio">
            <input
              type="radio"
              name="resolution"
              value={o.id}
              checked={choice === o.id}
              onChange={() => setChoice(o.id)}
            />
            <span>
              {o.label}
              <small className="crm-muted-note">{o.hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <Field
        label={needsNote ? 'Lý do' : 'Ghi chú (tùy chọn)'}
        htmlFor="adm-resolve-note"
        required={needsNote}
      >
        <textarea
          id="adm-resolve-note"
          className="ev-input ev-input--area"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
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

/* ---------------------------------------------------------------- tác phẩm */

type ArtFilter = 'all' | 'hidden';

function ArtworksView() {
  const [filter, setFilter] = useState<ArtFilter>('all');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<AdminArtwork> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hiding, setHiding] = useState<AdminArtwork | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    moderationApi
      .artworks(
        { q: search, moderation: filter === 'hidden' ? 'hidden' : undefined, page },
        ctrl.signal,
      )
      .then(
        (d) => {
          setData(d);
          setError(null);
        },
        (e: unknown) => {
          if (!ctrl.signal.aborted)
            setError(e instanceof ApiError ? e.message : 'Không tải được tác phẩm');
        },
      );
    return () => ctrl.abort();
  }, [filter, search, page, reload]);

  async function unhide(a: AdminArtwork) {
    setError(null);
    try {
      await moderationApi.moderateArtwork(a.id, false);
      setNotice(`Đã hiện lại “${a.title}”.`);
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không hiện lại được');
    }
  }

  return (
    <section className="crm-card">
      <div className="crm-toolbar">
        <Tabs<ArtFilter>
          label="Lọc tác phẩm"
          value={filter}
          tabs={[
            { id: 'all', label: 'Tất cả' },
            { id: 'hidden', label: 'Đang bị ẩn' },
          ]}
          onChange={(f) => {
            setFilter(f);
            setPage(1);
          }}
        />
        <SearchBox value={q} onChange={setQ} placeholder="Tìm tác phẩm, nghệ sĩ" />
      </div>
      {notice && (
        <p className="alert alert--info" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        !error && <p className="field__hint crm-pad">Đang tải…</p>
      ) : data.items.length === 0 ? (
        <div className="ev-empty">
          <p className="ev-empty__title">Không có tác phẩm nào</p>
        </div>
      ) : (
        <div className="crm-table admin-table--artworks" role="table" aria-label="Tác phẩm">
          <div className="crm-table__head" role="row">
            <span role="columnheader">Tác phẩm</span>
            <span role="columnheader">Nghệ sĩ</span>
            <span role="columnheader">Trạng thái</span>
            <span role="columnheader">Kiểm duyệt</span>
            <span role="columnheader">
              <span className="sr-only">Thao tác</span>
            </span>
          </div>
          {data.items.map((a) => (
            <div key={a.id} className="crm-table__row" role="row">
              <span role="cell" className="admin-art">
                {a.coverImage ? <img src={a.coverImage.thumbUrl} alt="" /> : <span />}
                {a.moderation || !a.sellerActive || a.status === 'draft' ? (
                  <span className="crm-ellipsis">{a.title}</span>
                ) : (
                  <Link to={`/artworks/${a.id}`} target="_blank" className="crm-name crm-ellipsis">
                    {a.title}
                  </Link>
                )}
              </span>
              <span role="cell" className="crm-ellipsis">
                {a.seller ? (
                  <Link to={`/admin/users/${a.sellerId}`}>{a.seller.displayName}</Link>
                ) : (
                  '—'
                )}
                {!a.sellerActive && <span className="crm-muted-note"> (đã khóa)</span>}
              </span>
              <span role="cell">{STATUS_LABEL[a.status]}</span>
              <span role="cell" className="crm-ellipsis">
                {a.moderation ? (
                  <span title={a.moderation.reason ?? undefined}>
                    <Badge tone="danger">Đã ẩn</Badge>{' '}
                    <span className="crm-muted-note">{a.moderation.reason}</span>
                  </span>
                ) : (
                  <span className="ev-muted">—</span>
                )}
              </span>
              <span role="cell">
                {a.moderation ? (
                  <button type="button" className="crm-textbtn" onClick={() => void unhide(a)}>
                    Hiện lại
                  </button>
                ) : (
                  <button
                    type="button"
                    className="crm-textbtn crm-textbtn--danger"
                    onClick={() => setHiding(a)}
                  >
                    Ẩn
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      {hiding && (
        <HideArtworkModal
          artwork={hiding}
          onClose={() => setHiding(null)}
          onDone={() => {
            setNotice(`Đã ẩn “${hiding.title}”. Nghệ sĩ thấy lý do trong trang quản lý tác phẩm.`);
            setHiding(null);
            setReload((n) => n + 1);
          }}
        />
      )}
    </section>
  );
}

function HideArtworkModal({
  artwork,
  onClose,
  onDone,
}: {
  artwork: AdminArtwork;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (reason.trim().length < 3) {
      setError('Nhập lý do (tối thiểu 3 ký tự)');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await moderationApi.moderateArtwork(artwork.id, true, reason.trim());
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không ẩn được');
      setBusy(false);
    }
  }
  return (
    <CrmModal
      title="Ẩn tác phẩm"
      desc={`“${artwork.title}” sẽ biến mất khỏi trang công khai và không mua được. Nghệ sĩ không đăng lại được cho tới khi bạn hiện lại.`}
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={<ModalButtons onCancel={onClose} busy={busy} label="Ẩn tác phẩm" />}
    >
      <Field label="Lý do" htmlFor="adm-hide-reason" required>
        <textarea
          id="adm-hide-reason"
          className="ev-input ev-input--area"
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="VD: Vi phạm bản quyền, nội dung không phù hợp…"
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
