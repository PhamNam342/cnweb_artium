import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { EventCard } from './EventCard';
import { eventsApi } from './events-api';
import type { EventSummary } from './types';

/** Tab "Sự kiện" trên trang nghệ sĩ: sắp diễn ra trước, rồi vài sự kiện đã qua. */
export function ArtistEvents({
  organizerId,
  name,
  isOwner,
}: {
  organizerId: string;
  name: string;
  isOwner: boolean;
}) {
  const [data, setData] = useState<{ upcoming: EventSummary[]; past: EventSummary[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([
      eventsApi.list({ organizerId, when: 'upcoming', pageSize: 12 }, ctrl.signal),
      eventsApi.list({ organizerId, when: 'past', pageSize: 6 }, ctrl.signal),
    ]).then(
      ([u, p]) => setData({ upcoming: u.items, past: p.items }),
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện');
      },
    );
    return () => ctrl.abort();
  }, [organizerId]);

  if (error) return <p className="alert alert--error">{error}</p>;
  if (!data) return <p className="field__hint">Đang tải…</p>;
  if (!data.upcoming.length && !data.past.length) {
    return (
      <div className="empty">
        <p className="empty__title">{name} chưa tổ chức sự kiện nào.</p>
        {isOwner && (
          <Link to="/events?create=1" className="btn btn--primary">
            Tạo sự kiện đầu tiên
          </Link>
        )}
      </div>
    );
  }
  return (
    <div className="artist-events">
      {data.upcoming.length > 0 && (
        <section>
          <h2>Sắp diễn ra</h2>
          <div className="event-grid">
            {data.upcoming.map((e) => (
              <EventCard key={e.id} event={e} />
            ))}
          </div>
        </section>
      )}
      {data.past.length > 0 && (
        <section>
          <h2>Đã diễn ra</h2>
          <div className="event-grid">
            {data.past.map((e) => (
              <EventCard key={e.id} event={e} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
