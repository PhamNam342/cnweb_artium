import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatDate, formatDateTime, vnd } from '../commerce/labels';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { errorText } from '../events/event-utils';
import { crmApi } from './crm-api';
import { PV_STATUS_LABEL } from './labels';
import { InviteModal, PrivateViewModal } from './PrivateViewModals';
import type { Invitee, PrivateView, PrivateViewStatus } from './types';
import { Badge, HeadButton, PageHead, SearchBox, SortHead, Tabs } from './ui';

const PV_TONE: Record<PrivateViewStatus, 'ok' | 'muted' | 'danger'> = {
  active: 'ok',
  expired: 'muted',
  revoked: 'danger',
};

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type PvTab = 'all' | PrivateViewStatus;

/**
 * /studio/private-views — lưới thẻ theo Figma "Inventory – Grid View": tiêu đề + nút ngoài thẻ,
 * tab + ô tìm trong thẻ, thẻ con viền #e3e3e3 bo 8 (ảnh 243px, tên 14px, menu ⋯).
 */
export function PrivateViewsPage() {
  const navigate = useNavigate();
  const [views, setViews] = useState<PrivateView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<PvTab>('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.privateViews(ctrl.signal).then(setViews, (e: unknown) => {
      if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được phòng xem riêng'));
    });
    return () => ctrl.abort();
  }, []);

  const count = (t: PvTab) =>
    views ? views.filter((v) => t === 'all' || v.status === t).length : undefined;
  const shown = useMemo(
    () =>
      (views ?? []).filter(
        (v) =>
          (tab === 'all' || v.status === tab) &&
          v.title.toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [views, tab, q],
  );

  async function remove(v: PrivateView) {
    if (!window.confirm(`Xóa phòng xem "${v.title}"?`)) return;
    try {
      await crmApi.removePrivateView(v.id);
      setViews((l) => l?.filter((x) => x.id !== v.id) ?? null);
    } catch (e) {
      setError(errorText(e, 'Không xóa được'));
    }
  }

  return (
    <div className="crm-page">
      <PageHead title="Private Views">
        <HeadButton icon="plusCircle" onClick={() => setCreating(true)}>
          Tạo phòng xem
        </HeadButton>
      </PageHead>
      <section className="crm-card">
        <div className="crm-toolbar">
          <Tabs<PvTab>
            label="Lọc phòng xem"
            value={tab}
            tabs={(['all', 'active', 'expired', 'revoked'] as PvTab[]).map((t) => ({
              id: t,
              label: t === 'all' ? 'Tất cả' : PV_STATUS_LABEL[t],
              count: count(t),
            }))}
            onChange={setTab}
          />
          <SearchBox value={q} onChange={setQ} placeholder="Tìm theo tên phòng xem" />
        </div>
        {error && (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        )}
        {!views ? (
          !error && <p className="field__hint crm-pad">Đang tải…</p>
        ) : shown.length === 0 ? (
          <div className="ev-empty">
            <p className="ev-empty__title">
              {views.length ? 'Không có phòng xem phù hợp' : 'Chưa có phòng xem riêng'}
            </p>
            {!views.length && (
              <p className="ev-empty__desc">
                Chọn vài tác phẩm (kể cả bản nháp chưa mở bán), gửi link bí mật cho khách thân thiết
                và xem ai đã mở.
              </p>
            )}
          </div>
        ) : (
          <ul className="crm-grid" aria-label="Phòng xem riêng">
            {shown.map((v) => {
              const cover = v.artworks.find((a) => a.coverImageUrl)?.coverImageUrl;
              return (
                <li key={v.id} className="crm-thumb">
                  <Link to={`/studio/private-views/${v.id}`} className="crm-thumb__img">
                    {cover ? (
                      <img src={cover} alt="" />
                    ) : (
                      <Icon name="privateView" size={56} aria-hidden />
                    )}
                    <span className="crm-thumb__count">{v.artworks.length} tác phẩm</span>
                  </Link>
                  <div className="crm-thumb__info">
                    <div className="crm-thumb__row">
                      <Link to={`/studio/private-views/${v.id}`} className="crm-thumb__title">
                        {v.title}
                      </Link>
                      <div className="ev-more">
                        <Menu label={`Tùy chọn ${v.title}`}>
                          {(close) => (
                            <>
                              <button
                                type="button"
                                role="menuitem"
                                className="menu__item"
                                onClick={() => {
                                  close();
                                  void copy(v.url);
                                }}
                              >
                                <Icon name="link" size={18} /> Sao chép link
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="menu__item menu__item--danger"
                                onClick={() => {
                                  close();
                                  void remove(v);
                                }}
                              >
                                <Icon name="trash" size={18} /> Xóa
                              </button>
                            </>
                          )}
                        </Menu>
                      </div>
                    </div>
                    <div className="crm-thumb__meta">
                      <Badge tone={PV_TONE[v.status]}>{PV_STATUS_LABEL[v.status]}</Badge>
                      {v.hasPassword && (
                        <span className="crm-thumb__lock" title="Có mật khẩu">
                          <Icon name="lock" size={14} aria-hidden />
                        </span>
                      )}
                      <span className="crm-thumb__sub">
                        {v.viewedInviteeCount}/{v.inviteeCount} đã xem
                        {v.expiresAt && ` · đến ${formatDate(v.expiresAt)}`}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {creating && (
        <PrivateViewModal
          view={null}
          onClose={() => setCreating(false)}
          onSaved={(v) => navigate(`/studio/private-views/${v.id}`)}
        />
      )}
    </div>
  );
}

/** Tải phòng xem theo :id (dùng cho trang chi tiết và trang khách mời). */
function usePrivateView(id: string) {
  const [view, setView] = useState<PrivateView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.privateView(id, ctrl.signal).then(setView, (e: unknown) => {
      if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được phòng xem'));
    });
    return () => ctrl.abort();
  }, [id]);
  return { view, setView, error, setError };
}

/**
 * /studio/private-views/:id — bố cục Figma "Upcoming Events – Viewing my own event": thẻ chính
 * (ảnh, nhãn, tên, các dòng thông tin, tác phẩm), cột phải "Quản lý" + "Khách mời" (3 số liệu).
 */
export function PrivateViewPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { view, setView, error, setError } = usePrivateView(id);
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!inviting) return;
    const ctrl = new AbortController();
    crmApi.invitees(id, ctrl.signal).then(setInvitees, () => undefined);
    return () => ctrl.abort();
  }, [id, inviting]);

  async function run(fn: () => Promise<PrivateView | void>, confirmText: string) {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r) setView(r);
    } catch (e) {
      setError(errorText(e, 'Không thực hiện được'));
    } finally {
      setBusy(false);
    }
  }

  const crumbs = [
    { label: 'Private Views', to: '/studio/private-views' },
    { label: view?.title ?? 'Phòng xem' },
  ];
  if (!view) {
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
  const cover = view.artworks.find((a) => a.coverImageUrl)?.coverImageUrl;

  return (
    <div className="crm-page">
      <PageHead crumbs={crumbs} />
      <div className="ev-detail">
        <article className="ev-panel ev-panel--main">
          <div className="ev-detail__image crm-pv-cover">
            {cover ? <img src={cover} alt="" /> : <Icon name="privateView" size={64} aria-hidden />}
          </div>
          <div className="ev-labels">
            <Badge tone={PV_TONE[view.status]}>{PV_STATUS_LABEL[view.status]}</Badge>
            <span className="ev-label ev-label--type">Private View</span>
          </div>
          <h1 className="ev-detail__title">{view.title}</h1>
          <ul className="ev-facts">
            <li>
              <Icon name="link" size={20} aria-hidden />
              <a href={view.url} target="_blank" rel="noreferrer" className="crm-ellipsis">
                {view.url}
              </a>
            </li>
            <li>
              <Icon name="calendar" size={20} aria-hidden />
              {view.expiresAt
                ? `Mở đến ${formatDateTime(view.expiresAt)}`
                : 'Không giới hạn thời gian'}
            </li>
            <li>
              <Icon name="eye" size={20} aria-hidden />
              {view.maxViews
                ? `${view.viewCount}/${view.maxViews} lượt xem`
                : `${view.viewCount} lượt xem`}{' '}
              <em>({view.maxViews ? 'có giới hạn' : 'không giới hạn'})</em>
            </li>
            <li>
              <Icon name="lock" size={20} aria-hidden />
              {view.hasPassword ? 'Có mật khẩu' : 'Không cần mật khẩu'}{' '}
              <em>
                ({view.showPrices ? 'hiện giá' : 'ẩn giá'},{' '}
                {view.allowPurchase ? 'cho mua tác phẩm đang bán' : 'chỉ xem'})
              </em>
            </li>
          </ul>
          {view.status !== 'active' && (
            <p className="alert alert--info">
              {view.status === 'revoked'
                ? 'Phòng xem đã bị thu hồi: link không mở được. "Đổi link" để mở lại với link mới.'
                : 'Phòng xem đã hết hạn hoặc hết lượt xem. Sửa hạn dùng / giới hạn để mở lại.'}
            </p>
          )}
          {view.description && (
            <div className="ev-block">
              <p className="ev-block__label">Lời nhắn cho khách</p>
              <p className="ev-block__text">{view.description}</p>
            </div>
          )}
          <div className="ev-block">
            <p className="ev-block__label">Tác phẩm ({view.artworks.length})</p>
            <div className="event-artworks">
              {view.artworks.map((a) => (
                <div key={a.artworkId} className="event-artwork">
                  <div className="event-artwork__img">
                    {a.coverImageUrl ? (
                      <img src={a.coverImageUrl} alt="" />
                    ) : (
                      <Icon name="image" size={28} aria-hidden />
                    )}
                  </div>
                  <span className="event-artwork__title">{a.title}</span>
                  <span className="event-artwork__meta">
                    {a.status === 'draft'
                      ? 'Bản nháp — chỉ xem'
                      : a.status === 'archived' || a.status === 'deleted'
                        ? 'Đã gỡ — khách không thấy'
                        : a.price !== null
                          ? vnd(a.price)
                          : 'Liên hệ'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </article>

        <aside className="ev-detail__side">
          <section className="ev-panel">
            <h2 className="ev-panel__title">Quản lý</h2>
            <div className="ev-actions">
              <button
                type="button"
                className="ev-btn ev-btn--grow"
                onClick={() => setEditing(true)}
              >
                <Icon name="edit" size={20} aria-hidden /> Sửa
              </button>
              <button
                type="button"
                className="ev-btn ev-btn--grow"
                disabled={view.status !== 'active'}
                onClick={() => setInviting(true)}
              >
                <Icon name="envelope" size={20} aria-hidden /> Mời
              </button>
              <button
                type="button"
                className="ev-btn ev-btn--icon"
                aria-label={copied ? 'Đã sao chép link' : 'Sao chép link'}
                title={copied ? 'Đã sao chép' : 'Sao chép link'}
                disabled={view.status !== 'active'}
                onClick={() =>
                  void copy(view.url).then((ok) => {
                    if (!ok) return;
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                }
              >
                <Icon name={copied ? 'check' : 'share'} size={20} />
              </button>
              <div className="ev-more">
                <Menu label={`Tùy chọn phòng xem ${view.title}`}>
                  {(close) => (
                    <>
                      <a
                        role="menuitem"
                        className="menu__item"
                        href={view.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={close}
                      >
                        <Icon name="globe" size={18} /> Xem như khách
                      </a>
                      <button
                        type="button"
                        role="menuitem"
                        className="menu__item"
                        disabled={busy}
                        onClick={() => {
                          close();
                          void run(
                            () => crmApi.rotateLink(view.id),
                            'Đổi link? Link cũ (kể cả trong email đã gửi) sẽ không mở được nữa.',
                          );
                        }}
                      >
                        <Icon name="link" size={18} /> Đổi link
                      </button>
                      {view.status !== 'revoked' && (
                        <button
                          type="button"
                          role="menuitem"
                          className="menu__item menu__item--danger"
                          disabled={busy}
                          onClick={() => {
                            close();
                            void run(
                              () => crmApi.revoke(view.id),
                              'Thu hồi? Không ai mở được link này nữa.',
                            );
                          }}
                        >
                          <Icon name="close" size={18} /> Thu hồi
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        className="menu__item menu__item--danger"
                        onClick={() => {
                          close();
                          void run(async () => {
                            await crmApi.removePrivateView(view.id);
                            navigate('/studio/private-views');
                          }, `Xóa phòng xem "${view.title}"?`);
                        }}
                      >
                        <Icon name="trash" size={18} /> Xóa
                      </button>
                    </>
                  )}
                </Menu>
              </div>
            </div>
            {error && (
              <p className="alert alert--error crm-panel-note" role="alert">
                {error}
              </p>
            )}
          </section>

          <section className="ev-panel">
            <header className="ev-panel__head">
              <h2 className="ev-panel__title">Khách mời</h2>
              <Link to={`/studio/private-views/${view.id}/guests`} className="ev-link">
                Xem danh sách
              </Link>
            </header>
            <div className="ev-stats">
              <div className="ev-stat">
                <strong>{view.inviteeCount}</strong>
                <span>Đã mời</span>
              </div>
              <div className="ev-stat">
                <strong>{view.viewedInviteeCount}</strong>
                <span>Đã xem</span>
              </div>
              <div className="ev-stat">
                <strong>{view.viewCount}</strong>
                <span>Lượt xem</span>
              </div>
            </div>
          </section>
        </aside>
      </div>

      {editing && (
        <PrivateViewModal
          view={view}
          onClose={() => setEditing(false)}
          onSaved={(v) => {
            setView(v);
            setEditing(false);
          }}
        />
      )}
      {inviting && (
        <InviteModal
          view={view}
          already={new Set(invitees.map((i) => i.email))}
          onClose={() => setInviting(false)}
          onDone={() => {
            setInviting(false);
            void crmApi.privateView(view.id).then(setView);
          }}
        />
      )}
    </div>
  );
}

type GuestTab = 'viewed' | 'pending' | 'all';

/** /studio/private-views/:id/guests — danh sách khách mời theo Figma "Guest list / invited". */
export function PrivateViewGuestsPage() {
  const { id = '' } = useParams();
  const { view, setView, error } = usePrivateView(id);
  const [invitees, setInvitees] = useState<Invitee[] | null>(null);
  const [tab, setTab] = useState<GuestTab>('all');
  const [sortName, setSortName] = useState(false);
  const [inviting, setInviting] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.invitees(id, ctrl.signal).then(setInvitees, () => setInvitees([]));
    return () => ctrl.abort();
  }, [id]);

  const list = useMemo(() => {
    const l = (invitees ?? []).filter(
      (i) => tab === 'all' || (tab === 'viewed' ? !!i.viewedAt : !i.viewedAt),
    );
    return sortName
      ? [...l].sort((a, b) => (a.fullName ?? a.email).localeCompare(b.fullName ?? b.email, 'vi'))
      : l;
  }, [invitees, tab, sortName]);
  const n = (t: GuestTab) =>
    invitees?.filter((i) => t === 'all' || (t === 'viewed' ? !!i.viewedAt : !i.viewedAt)).length;

  return (
    <div className="crm-page">
      <PageHead
        crumbs={[
          { label: 'Private Views', to: '/studio/private-views' },
          { label: view?.title ?? 'Phòng xem', to: `/studio/private-views/${id}` },
          { label: 'Khách mời' },
        ]}
      />
      {error && <p className="alert alert--error">{error}</p>}
      <section className="crm-card">
        <header className="crm-card__head">
          <h1 className="crm-card__title">Khách mời</h1>
          {view?.status === 'active' && (
            <HeadButton icon="plusCircle" onClick={() => setInviting(true)}>
              Mời thêm
            </HeadButton>
          )}
        </header>
        <div className="crm-toolbar">
          <Tabs<GuestTab>
            label="Lọc khách mời"
            value={tab}
            tabs={[
              { id: 'all', label: 'Tất cả', count: n('all') },
              { id: 'viewed', label: 'Đã xem', count: n('viewed') },
              { id: 'pending', label: 'Chưa xem', count: n('pending') },
            ]}
            onChange={setTab}
          />
        </div>
        {!invitees ? (
          <p className="field__hint crm-pad">Đang tải…</p>
        ) : list.length === 0 ? (
          <div className="ev-empty">
            <p className="ev-empty__title">
              {invitees.length ? 'Không có khách trong mục này' : 'Chưa mời ai'}
            </p>
            {!invitees.length && (
              <p className="ev-empty__desc">
                Mỗi người được mời nhận một email kèm link riêng, bạn sẽ biết ai đã mở.
              </p>
            )}
          </div>
        ) : (
          <div className="crm-table crm-table--invitees" role="table" aria-label="Khách mời">
            <div className="crm-table__head" role="row">
              <SortHead label="Tên" active={sortName} onClick={() => setSortName((s) => !s)} />
              <SortHead label="Email" />
              <SortHead label="Mời lúc" />
              <SortHead label="Trạng thái" />
              <span role="columnheader" aria-label="Thao tác" />
            </div>
            {list.map((i) => (
              <div key={i.id} className="crm-table__row" role="row">
                <span role="cell" className="crm-cell-name">
                  <span className="crm-name">{i.fullName ?? '—'}</span>
                </span>
                <span role="cell" className="crm-ellipsis">
                  {i.email}
                </span>
                <span role="cell">{formatDateTime(i.invitedAt)}</span>
                <span role="cell">
                  {i.viewedAt ? (
                    <span className="crm-status" data-tone="ok">
                      Đã xem · {formatDateTime(i.viewedAt)}
                    </span>
                  ) : (
                    <span className="crm-status" data-tone="muted">
                      Đã gửi email
                    </span>
                  )}
                </span>
                <span role="cell">
                  <button
                    type="button"
                    className="crm-iconbtn"
                    aria-label={`Bỏ mời ${i.email}`}
                    title="Bỏ khỏi danh sách"
                    onClick={() =>
                      void crmApi
                        .removeInvitee(id, i.id)
                        .then(() => setInvitees((l) => l?.filter((x) => x.id !== i.id) ?? null))
                    }
                  >
                    <Icon name="close" size={16} />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
      {inviting && view && (
        <InviteModal
          view={view}
          already={new Set(invitees?.map((i) => i.email) ?? [])}
          onClose={() => setInviting(false)}
          onDone={(l) => {
            setInvitees(l);
            setInviting(false);
            void crmApi.privateView(id).then(setView);
          }}
        />
      )}
    </div>
  );
}
