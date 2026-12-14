import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EventCard } from '../events/EventCard';
import { eventsApi } from '../events/events-api';
import type { EventSummary } from '../events/types';

/** Tab "Sự kiện" ở trang Khám phá: tối đa 8 sự kiện công khai sắp/đang diễn ra, kèm link sang trang Sự kiện. */
export function EventsTab({ q }: { q: string }) {
  // Gắn kết quả với từ khóa đã tải: đổi từ khóa => coi như đang tải, không cần reset state trong effect
  const [result, setResult] = useState<{ q: string; items: EventSummary[] | null } | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.list({ when: 'upcoming', q, page: 1, pageSize: 8 }, ctrl.signal).then(
      (res) => setResult({ q, items: res.items }),
      (e: unknown) => {
        if ((e as Error).name !== 'AbortError') setResult({ q, items: null });
      },
    );
    return () => ctrl.abort();
  }, [q]);
  const current = result?.q === q ? result : null;
  const items = current ? current.items : null;
  const failed = current !== null && current.items === null;

  return (
    <div className="explore-events">
      <div className="explore-moments__bar">
        <p className="field__hint">Triển lãm, khai mạc, workshop và talk sắp diễn ra.</p>
        <Link to="/events" className="btn btn--outline">
          Xem tất cả sự kiện
        </Link>
      </div>
      {failed ? (
        <div className="empty">
          <p className="empty__title">Không tải được sự kiện, vui lòng thử lại.</p>
        </div>
      ) : items === null ? (
        <p className="field__hint">Đang tải…</p>
      ) : items.length === 0 ? (
        <div className="empty">
          <p className="empty__title">
            {q ? `Không có sự kiện nào khớp “${q}”.` : 'Chưa có sự kiện sắp diễn ra.'}
          </p>
        </div>
      ) : (
        <div className="ev-grid-cards">
          {items.map((e) => (
            <EventCard key={e.id} event={e} />
          ))}
        </div>
      )}
    </div>
  );
}
