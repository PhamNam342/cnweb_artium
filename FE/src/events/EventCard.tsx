import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { dateBadge, EVENT_TYPE_LABEL, locationShort } from './labels';
import type { EventSummary } from './types';

/**
 * Thẻ sự kiện theo Figma "Event Card": ảnh 180px, ô ngày ở góc phải (tháng trên nền xanh + ngày lớn),
 * dòng "LOẠI · ĐỊA ĐIỂM", tên 2 dòng; `actions` (nút Khách / Chia sẻ / ⋯) nằm dưới cùng.
 */
export function EventCard({
  event: e,
  note,
  actions,
}: {
  event: EventSummary;
  note?: string;
  actions?: ReactNode;
}) {
  const badge = dateBadge(e.startsAt, e.timezone);
  const flag =
    e.status === 'draft'
      ? { text: 'Nháp', tone: 'muted' }
      : e.status === 'cancelled'
        ? { text: 'Đã hủy', tone: 'danger' }
        : e.phase === 'ongoing'
          ? { text: 'Đang diễn ra', tone: 'live' }
          : e.phase === 'ended'
            ? { text: 'Đã kết thúc', tone: 'muted' }
            : e.seatsLeft === 0
              ? { text: 'Hết chỗ', tone: 'muted' }
              : null;
  return (
    <article
      className="ev-card"
      data-type={e.type}
      data-dimmed={e.status === 'cancelled' || undefined}
    >
      <Link to={`/events/${e.id}`} className="ev-card__link">
        <div className="ev-card__image">
          {e.coverImageUrl ? (
            <img src={e.coverImageUrl} alt="" loading="lazy" />
          ) : (
            <Icon name="calendar" size={36} aria-hidden />
          )}
          {flag && (
            <span className="ev-card__flag" data-tone={flag.tone}>
              {flag.text}
            </span>
          )}
          <span className="date-badge" aria-hidden>
            <span className="date-badge__month">{badge.month}</span>
            <span className="date-badge__day">{badge.day}</span>
          </span>
        </div>
        <div className="ev-card__text">
          <p className="ev-card__meta">
            {EVENT_TYPE_LABEL[e.type]} · {locationShort(e.location)}
          </p>
          <h3 className="ev-card__title">{e.title}</h3>
          {note && <p className="ev-card__note">{note}</p>}
        </div>
      </Link>
      {actions && <div className="ev-card__actions">{actions}</div>}
    </article>
  );
}
