import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { ApiError } from '../lib/api';
import { errorText } from './event-utils';
import { inviteNotice } from './event-utils';
import { EventInviteModal } from './EventInviteModal';
import { eventsApi } from './events-api';
import { formatDateTime } from './labels';
import type {
  EventDetail,
  EventInvite,
  InviteRsvp,
  InviteStats,
  Page,
  Registration,
  RegistrationStats,
} from './types';

/**
 * Tab theo Figma "Guest list": Going / Maybe / Invited, thêm "Chờ chỗ" và "Đã hủy" của luồng đăng ký.
 * Tham dự / Chờ chỗ / Đã hủy đọc từ đăng ký; Có thể / Đã mời đọc từ lời mời.
 */
type Tab = 'registered' | 'maybe' | 'invited' | 'waitlisted' | 'cancelled';
const TABS: { id: Tab; label: string }[] = [
  { id: 'registered', label: 'Tham dự' },
  { id: 'maybe', label: 'Có thể' },
  { id: 'invited', label: 'Đã mời' },
  { id: 'waitlisted', label: 'Chờ chỗ' },
  { id: 'cancelled', label: 'Đã hủy' },
];
const isInviteTab = (t: Tab): t is 'maybe' | 'invited' => t === 'maybe' || t === 'invited';

type RegPage = Page<Registration> & { stats: RegistrationStats };
type InvPage = Page<EventInvite> & { stats: InviteStats };

/** "RSVP Status" theo Figma: ✅ Going, ? Maybe, ✕ Not going, Email sent, Undelivered. */
export function RsvpStatus({ invite: i }: { invite: EventInvite }) {
  const map: Record<Exclude<InviteRsvp, 'pending'>, { icon: string; text: string }> = {
    going: { icon: '✅', text: 'Tham dự' },
    maybe: { icon: '❓', text: 'Có thể' },
    not_going: { icon: '❌', text: 'Không tham dự' },
  };
  if (i.rsvp !== 'pending') {
    const m = map[i.rsvp];
    return (
      <span className="ev-rsvp" data-rsvp={i.rsvp}>
        <span aria-hidden>{m.icon}</span> {m.text}
      </span>
    );
  }
  if (i.delivery === 'failed') {
    return (
      <span className="ev-rsvp" data-rsvp="failed" title={i.deliveryError ?? undefined}>
        Không gửi được
      </span>
    );
  }
  return <span className="ev-rsvp">{i.delivery === 'sent' ? 'Đã gửi email' : 'Đang gửi'}</span>;
}

/** /events/:id/guests — danh sách khách của người tổ chức (Figma "Guest list" + "Guest list / invited"). */
export function EventGuestsPage() {
  const { id = '' } = useParams();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [tab, setTab] = useState<Tab>('registered');
  const [regs, setRegs] = useState<RegPage | null>(null);
  const [invs, setInvs] = useState<InvPage | null>(null);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.get(id, ctrl.signal).then(setEvent, (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện');
    });
    return () => ctrl.abort();
  }, [id, reload]);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const onFail = (ctrl: AbortController) => (e: unknown) => {
    if (ctrl.signal.aborted) return;
    setError(
      e instanceof ApiError && (e.status === 404 || e.status === 403)
        ? 'Chỉ người tổ chức mới xem được danh sách khách.'
        : errorText(e, 'Không tải được danh sách khách'),
    );
  };

  // Số liệu cho nhãn tab: tải cả hai nguồn một lần, danh sách theo tab đang mở
  useEffect(() => {
    const ctrl = new AbortController();
    const regTab = isInviteTab(tab) ? 'registered' : tab;
    eventsApi.registrations(id, regTab, 1, ctrl.signal).then(setRegs, onFail(ctrl));
    return () => ctrl.abort();
  }, [id, tab, reload]);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi
      .invites(id, { rsvp: tab === 'maybe' ? 'maybe' : undefined, q: search }, ctrl.signal)
      .then(setInvs, onFail(ctrl));
    return () => ctrl.abort();
  }, [id, tab, search, reload]);

  const count = (t: Tab): number | null => {
    if (t === 'maybe') return invs?.stats.maybe ?? null;
    if (t === 'invited') return invs?.stats.invited ?? null;
    return regs?.stats[t] ?? null;
  };
  const canInvite = event?.status === 'published' && event.phase !== 'ended';

  async function act(fn: () => Promise<unknown>, done: string) {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(done);
      setReload((n) => n + 1);
    } catch (e) {
      setError(errorText(e, 'Có lỗi, vui lòng thử lại'));
    }
  }

  return (
    <div className="ev-page">
      <nav className="ev-crumbs" aria-label="Đường dẫn">
        <Link to="/events">Sự kiện</Link>
        <Icon name="chevronRight" size={12} aria-hidden />
        <Link to={`/events/${id}`}>{event?.title ?? 'Sự kiện'}</Link>
        <Icon name="chevronRight" size={12} aria-hidden />
        <span aria-current="page">Khách</span>
      </nav>

      <section className="ev-section">
        <header className="ev-section__head">
          <h1 className="ev-section__title">Khách</h1>
          {regs && event && !isInviteTab(tab) && (
            <span className="ev-muted">
              {regs.stats.seats}
              {event.capacity !== null && ` / ${event.capacity}`} chỗ đã giữ (tính cả người đi cùng)
            </span>
          )}
          {canInvite && (
            <button
              type="button"
              className="ev-btn ev-section__action"
              onClick={() => setInviting(true)}
            >
              <Icon name="envelope" size={20} aria-hidden />
              <span>Mời khách</span>
            </button>
          )}
        </header>
        <div className="ev-tabs" role="tablist" aria-label="Lọc khách">
          {TABS.map((t) => {
            const n = count(t.id);
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="ev-tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                {t.label}
                {n !== null && ` (${n})`}
              </button>
            );
          })}
        </div>
        {isInviteTab(tab) && (
          <label className="ev-search ev-guests__search">
            <Icon name="search" size={18} aria-hidden />
            <input
              type="search"
              aria-label="Tìm người đã mời"
              placeholder="Tìm theo tên hoặc email"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        )}
        {notice && (
          <p className="alert alert--info" role="status">
            {notice}
          </p>
        )}
        {error && <p className="alert alert--error">{error}</p>}
        {isInviteTab(tab) ? (
          <InviteTable
            data={invs}
            hasError={!!error}
            emptyText={
              tab === 'maybe'
                ? 'Chưa ai trả lời “Có thể”'
                : search
                  ? 'Không tìm thấy người nào'
                  : 'Chưa mời ai'
            }
            emptyAction={
              canInvite && tab === 'invited' && !search ? () => setInviting(true) : undefined
            }
            canResend={!!canInvite}
            onResend={(i) =>
              void act(() => eventsApi.resendInvite(id, i.id), `Đã gửi lại lời mời tới ${i.email}.`)
            }
            onRevoke={(i) => {
              if (
                !window.confirm(`Thu hồi lời mời của ${i.email}? Link trong email sẽ hết hiệu lực.`)
              )
                return;
              void act(
                () => eventsApi.revokeInvite(id, i.id),
                `Đã thu hồi lời mời của ${i.email}.`,
              );
            }}
          />
        ) : (
          <RegistrationTable
            data={regs}
            hasError={!!error}
            waitlist={tab === 'waitlisted'}
            timezone={event?.timezone}
          />
        )}
      </section>

      {inviting && (
        <EventInviteModal
          eventId={id}
          already={new Set(invs?.items.map((i) => i.email))}
          onClose={() => setInviting(false)}
          onDone={(r) => {
            setInviting(false);
            setNotice(inviteNotice(r));
            setTab('invited');
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

function InviteTable({
  data,
  hasError,
  emptyText,
  emptyAction,
  canResend,
  onResend,
  onRevoke,
}: {
  data: InvPage | null;
  hasError: boolean;
  emptyText: string;
  emptyAction?: () => void;
  canResend: boolean;
  onResend: (i: EventInvite) => void;
  onRevoke: (i: EventInvite) => void;
}) {
  if (!data) return hasError ? null : <p className="field__hint ev-section__pad">Đang tải…</p>;
  if (data.items.length === 0) {
    return (
      <div className="ev-empty">
        <p className="ev-empty__title">{emptyText}</p>
        {emptyAction && (
          <button type="button" className="ev-create" onClick={emptyAction}>
            Mời khách
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="ev-table ev-table--invites" role="table" aria-label="Danh sách đã mời">
      <div className="ev-table__head" role="row">
        <span role="columnheader">Tên</span>
        <span role="columnheader">Email</span>
        <span role="columnheader">Trên Artium?</span>
        <span role="columnheader">Phản hồi</span>
        <span role="columnheader">
          <span className="sr-only">Thao tác</span>
        </span>
      </div>
      {data.items.map((i) => {
        const name = i.user?.fullName ?? i.name ?? i.email;
        return (
          <div key={i.id} className="ev-table__row" role="row">
            <span role="cell" className="ev-table__name">
              {i.user?.sellerSlug ? <Link to={`/artists/${i.user.sellerSlug}`}>{name}</Link> : name}
            </span>
            <span role="cell" className="ev-table__clip">
              {i.email}
            </span>
            <span role="cell">{i.user ? 'Có' : 'Không'}</span>
            <span role="cell">
              <RsvpStatus invite={i} />
            </span>
            <span role="cell" className="ev-table__more">
              <Menu label={`Tùy chọn lời mời ${i.email}`}>
                {(close) => (
                  <>
                    {canResend && (
                      <button
                        type="button"
                        role="menuitem"
                        className="menu__item"
                        onClick={() => {
                          close();
                          onResend(i);
                        }}
                      >
                        <Icon name="envelope" size={18} /> Gửi lại email
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="menu__item menu__item--danger"
                      onClick={() => {
                        close();
                        onRevoke(i);
                      }}
                    >
                      <Icon name="trash" size={18} /> Thu hồi lời mời
                    </button>
                  </>
                )}
              </Menu>
            </span>
          </div>
        );
      })}
      {data.total > data.items.length && (
        <p className="field__hint">
          Đang hiện {data.items.length} / {data.total} người — tìm theo tên hoặc email để lọc.
        </p>
      )}
    </div>
  );
}

function RegistrationTable({
  data,
  hasError,
  waitlist,
  timezone,
}: {
  data: RegPage | null;
  hasError: boolean;
  waitlist: boolean;
  timezone?: string;
}) {
  if (!data) return hasError ? null : <p className="field__hint ev-section__pad">Đang tải…</p>;
  if (data.items.length === 0) {
    return (
      <div className="ev-empty">
        <p className="ev-empty__title">Chưa có ai trong mục này</p>
      </div>
    );
  }
  return (
    <div className="ev-table" role="table" aria-label="Danh sách khách">
      <div className="ev-table__head" role="row">
        <span role="columnheader">Tên</span>
        <span role="columnheader">Số người</span>
        <span role="columnheader">{waitlist ? 'Vị trí chờ' : 'Nguồn'}</span>
        <span role="columnheader">Đăng ký lúc</span>
      </div>
      {data.items.map((r) => {
        const name = r.user?.fullName ?? r.guestName ?? r.guestEmail ?? 'Khách';
        return (
          <div key={r.id} className="ev-table__row" role="row">
            <span role="cell" className="ev-table__name">
              <Avatar name={name} url={r.user?.avatarUrl} size={28} />
              {r.user?.sellerSlug ? <Link to={`/artists/${r.user.sellerSlug}`}>{name}</Link> : name}
            </span>
            <span role="cell">{r.guestCount}</span>
            <span role="cell">
              {r.status === 'waitlisted' && r.waitlistPosition
                ? `#${r.waitlistPosition}`
                : r.source === 'online'
                  ? 'Tự đăng ký'
                  : r.source === 'invite'
                    ? 'Được mời'
                    : 'Tại chỗ'}
            </span>
            <span role="cell">{formatDateTime(r.createdAt, timezone)}</span>
          </div>
        );
      })}
    </div>
  );
}
