import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { eventsApi } from './events-api';
import { formatDateTime } from './labels';
import type {
  EventDetail,
  Page,
  Registration,
  RegistrationStats,
  RegistrationStatus,
} from './types';

const TABS: { id: RegistrationStatus; label: string; stat: keyof RegistrationStats }[] = [
  { id: 'registered', label: 'Tham dự', stat: 'registered' },
  { id: 'waitlisted', label: 'Chờ chỗ', stat: 'waitlisted' },
  { id: 'cancelled', label: 'Đã hủy', stat: 'cancelled' },
];

/** /events/:id/guests — danh sách khách của người tổ chức (Figma "Guest list"). */
export function EventGuestsPage() {
  const { id = '' } = useParams();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [tab, setTab] = useState<RegistrationStatus>('registered');
  const [data, setData] = useState<(Page<Registration> & { stats: RegistrationStats }) | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.get(id, ctrl.signal).then(setEvent, (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện');
    });
    return () => ctrl.abort();
  }, [id]);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.registrations(id, tab, 1, ctrl.signal).then(setData, (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(
          e instanceof ApiError && (e.status === 404 || e.status === 403)
            ? 'Chỉ người tổ chức mới xem được danh sách khách.'
            : e instanceof ApiError
              ? e.message
              : 'Không tải được danh sách khách',
        );
    });
    return () => ctrl.abort();
  }, [id, tab]);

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
          {data && event && (
            <span className="ev-muted">
              {data.stats.seats}
              {event.capacity !== null && ` / ${event.capacity}`} chỗ đã giữ (tính cả người đi cùng)
            </span>
          )}
        </header>
        <div className="ev-tabs" role="tablist" aria-label="Lọc khách">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              className="ev-tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {data && ` (${data.stats[t.stat]})`}
            </button>
          ))}
        </div>
        {error && <p className="alert alert--error">{error}</p>}
        {!data ? (
          !error && <p className="field__hint ev-section__pad">Đang tải…</p>
        ) : data.items.length === 0 ? (
          <div className="ev-empty">
            <p className="ev-empty__title">Chưa có ai trong mục này</p>
          </div>
        ) : (
          <div className="ev-table" role="table" aria-label="Danh sách khách">
            <div className="ev-table__head" role="row">
              <span role="columnheader">Tên</span>
              <span role="columnheader">Số người</span>
              <span role="columnheader">{tab === 'waitlisted' ? 'Vị trí chờ' : 'Nguồn'}</span>
              <span role="columnheader">Đăng ký lúc</span>
            </div>
            {data.items.map((r) => {
              const name = r.user?.fullName ?? r.guestName ?? r.guestEmail ?? 'Khách';
              return (
                <div key={r.id} className="ev-table__row" role="row">
                  <span role="cell" className="ev-table__name">
                    <Avatar name={name} url={r.user?.avatarUrl} size={28} />
                    {r.user?.sellerSlug ? (
                      <Link to={`/artists/${r.user.sellerSlug}`}>{name}</Link>
                    ) : (
                      name
                    )}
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
                  <span role="cell">{formatDateTime(r.createdAt, event?.timezone)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
