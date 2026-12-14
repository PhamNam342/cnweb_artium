import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { ReportButton } from '../social/ReportDialog';
import { EventFormModal } from './EventFormModal';
import { calendarUrl, inviteNotice } from './event-utils';
import { EventInviteModal } from './EventInviteModal';
import { ArtworkPickerModal, EventMenu, GuestsButton, ShareButton } from './EventManage';
import { eventsApi } from './events-api';
import {
  EVENT_TYPE_LABEL,
  formatDateSpan,
  formatDateTime,
  formatTimeSpan,
  MAX_GUESTS,
} from './labels';
import type { EventDetail } from './types';

/** Nhãn trạng thái (Figma "ONGOING" viền xanh lá có chấm). */
function statusLabel(e: EventDetail): { text: string; tone: string } {
  if (e.status === 'draft') return { text: 'Nháp', tone: 'muted' };
  if (e.status === 'cancelled') return { text: 'Đã hủy', tone: 'danger' };
  if (e.phase === 'ongoing') return { text: 'Đang diễn ra', tone: 'live' };
  if (e.phase === 'ended') return { text: 'Đã kết thúc', tone: 'muted' };
  return { text: 'Sắp diễn ra', tone: 'soon' };
}

/** Trang chi tiết sự kiện theo Figma "Upcoming Events - Viewing other's / my own event". */
export function EventDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.get(id, ctrl.signal).then(setEvent, (e: unknown) => {
      if (ctrl.signal.aborted) return;
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setNotFound(true);
      else setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện');
    });
    return () => ctrl.abort();
  }, [id]);

  if (notFound) {
    return (
      <div className="ev-page">
        <div className="ev-section">
          <div className="ev-empty">
            <p className="ev-empty__title">Sự kiện không tồn tại hoặc chưa được công bố.</p>
            <Link to="/events" className="ev-create">
              Xem các sự kiện khác
            </Link>
          </div>
        </div>
      </div>
    );
  }
  if (error) return <p className="alert alert--error">{error}</p>;
  if (!event) return <p className="field__hint">Đang tải…</p>;

  const e = event;
  return (
    <div className="ev-page">
      <nav className="ev-crumbs" aria-label="Đường dẫn">
        <Link to="/events">Sự kiện</Link>
        <Icon name="chevronRight" size={12} aria-hidden />
        <span aria-current="page">{e.title}</span>
      </nav>

      {e.status === 'cancelled' && (
        <p className="alert alert--error" role="status">
          Sự kiện này đã bị hủy{e.cancelledAt ? ` lúc ${formatDateTime(e.cancelledAt)}` : ''}.
        </p>
      )}
      {e.status === 'draft' && (
        <p className="alert alert--info" role="status">
          Bản nháp: chỉ bạn nhìn thấy trang này. Mở menu ⋯ → “Đăng sự kiện” để công bố; người theo
          dõi bạn sẽ nhận thông báo.
        </p>
      )}

      <div className="ev-detail">
        <EventMain event={e} />

        <aside className="ev-detail__side">
          <section className="ev-panel">
            <h2 className="ev-panel__title">{e.isOrganizer ? 'Quản lý' : 'Tham gia sự kiện'}</h2>
            {e.isOrganizer ? (
              <div className="ev-actions">
                {e.status !== 'cancelled' && e.phase !== 'ended' && (
                  <button
                    type="button"
                    className="ev-btn ev-btn--grow"
                    onClick={() => setEditing(true)}
                  >
                    <Icon name="edit" size={20} aria-hidden />
                    <span>Sửa sự kiện</span>
                  </button>
                )}
                {e.status === 'published' && e.phase !== 'ended' && (
                  <button type="button" className="ev-btn" onClick={() => setInviting(true)}>
                    <Icon name="envelope" size={20} aria-hidden />
                    <span>Mời</span>
                  </button>
                )}
                <GuestsButton id={e.id} />
                <ShareButton id={e.id} iconOnly />
                <EventMenu
                  event={e}
                  showEdit={false}
                  onEdit={() => setEditing(true)}
                  onArtworks={() => setPicking(true)}
                  onChanged={setEvent}
                  onRemoved={() => navigate('/events', { replace: true })}
                />
              </div>
            ) : (
              <>
                <RegisterActions event={e} onChange={setEvent} />
                {e.status !== 'draft' && (
                  <div className="ev-actions ev-actions--links">
                    <ReportButton targetType="event" targetId={e.id} />
                  </div>
                )}
              </>
            )}
            {e.moderation && (
              <p className="alert alert--error ev-moderation" role="status">
                Sự kiện đang bị quản trị viên ẩn khỏi trang công khai
                {e.moderation.reason ? `: ${e.moderation.reason}` : ''}. Khách không xem và đăng ký
                được; liên hệ hỗ trợ Artium nếu cho rằng đây là nhầm lẫn.
              </p>
            )}
            {notice && (
              <p className="ev-hint" role="status">
                {notice}
              </p>
            )}
          </section>

          <GuestStatsPanel event={e} />
        </aside>
      </div>

      {editing && (
        <EventFormModal
          initial={e}
          onClose={() => setEditing(false)}
          onSaved={(res) => {
            setEvent(res);
            setEditing(false);
          }}
        />
      )}
      {inviting && (
        <EventInviteModal
          eventId={e.id}
          already={new Set()}
          onClose={() => setInviting(false)}
          onDone={(r) => {
            setInviting(false);
            setNotice(inviteNotice(r));
            void eventsApi.get(e.id).then(setEvent, () => undefined);
          }}
        />
      )}
      {picking && (
        <ArtworkPickerModal
          event={e}
          onClose={() => setPicking(false)}
          onSaved={(res) => {
            setEvent(res);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** Cột chính trang sự kiện: ảnh, nhãn, tiêu đề, địa điểm / giờ, giới thiệu, tác phẩm, người tổ chức. */
export function EventMain({ event: e }: { event: EventDetail }) {
  const status = statusLabel(e);
  const artworks = [
    ...e.artworks.filter((a) => a.isFeatured),
    ...e.artworks.filter((a) => !a.isFeatured),
  ];
  return (
    <article className="ev-panel ev-panel--main">
      <div className="ev-detail__image" data-type={e.type}>
        {e.coverImageUrl ? (
          <img src={e.coverImageUrl} alt="" />
        ) : (
          <Icon name="calendar" size={48} aria-hidden />
        )}
      </div>

      <div className="ev-labels">
        <span className="ev-label ev-label--status" data-tone={status.tone}>
          {status.text}
        </span>
        <span className="ev-label ev-label--type">{EVENT_TYPE_LABEL[e.type]}</span>
      </div>
      <h1 className="ev-detail__title">{e.title}</h1>

      <ul className="ev-facts">
        <li>
          <Icon name="pin" size={24} aria-hidden />
          <span className="sr-only">Địa điểm: </span>
          {e.location.mode === 'online' ? (
            e.location.url ? (
              <a href={e.location.url} target="_blank" rel="noreferrer noopener">
                Vào phòng online
              </a>
            ) : (
              <span>
                Online <em>(Link tham gia hiện sau khi bạn có chỗ)</em>
              </span>
            )
          ) : (
            <span>
              {[e.location.venue, e.location.address].filter(Boolean).join(' · ')}
              {e.location.address && (
                <>
                  {' '}
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.location.address)}`}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    Xem bản đồ
                  </a>
                </>
              )}
            </span>
          )}
        </li>
        <li>
          <Icon name="calendar" size={24} aria-hidden />
          <span>{formatDateSpan(e.startsAt, e.endsAt, e.timezone)}</span>
        </li>
        <li>
          <Icon name="clock" size={24} aria-hidden />
          <span>
            {formatTimeSpan(e.startsAt, e.endsAt, e.timezone)} <em>(UTC +07:00)</em>
          </span>
        </li>
        <li>
          <Icon name="globe" size={24} aria-hidden />
          <span>
            {e.visibility === 'public' ? 'Công khai' : 'Riêng tư'}{' '}
            <em>
              ({e.visibility === 'public' ? 'Ai trên Artium cũng thấy' : 'Chỉ người có link'})
            </em>
          </span>
        </li>
      </ul>

      <div className="ev-block">
        <p className="ev-block__label">Giới thiệu</p>
        <p className="ev-block__text">{e.description || 'Người tổ chức chưa viết giới thiệu.'}</p>
      </div>

      {artworks.length > 0 && (
        <div className="ev-block">
          <p className="ev-block__label">Tác phẩm trưng bày</p>
          <div className="event-artworks">
            {artworks.map((a) => (
              <Link
                key={a.id}
                to={`/artworks/${a.id}`}
                className="event-artwork"
                data-featured={a.isFeatured || undefined}
              >
                <div className="event-artwork__img">
                  {a.coverImageUrl ? <img src={a.coverImageUrl} alt="" loading="lazy" /> : null}
                  {a.isFeatured && <span className="event-artwork__badge">Nổi bật</span>}
                </div>
                <span>{a.title}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="ev-block">
        <p className="ev-block__label">Tổ chức bởi</p>
        <Link
          to={e.organizer.sellerSlug ? `/artists/${e.organizer.sellerSlug}` : '#'}
          className="ev-person"
        >
          <Avatar name={e.organizer.fullName} url={e.organizer.avatarUrl} size={40} />
          <span>
            <strong>{e.organizer.fullName}</strong>
            {e.organizer.sellerSlug && <small>@{e.organizer.sellerSlug}</small>}
          </span>
        </Link>
      </div>
    </article>
  );
}

/** Ô "Khách" (Figma "Guests": Going / Maybe / Invited) + số chỗ. */
export function GuestStatsPanel({ event: e }: { event: EventDetail }) {
  return (
    <section className="ev-panel">
      <header className="ev-panel__head">
        <h2 className="ev-panel__title">Khách</h2>
        {e.isOrganizer && (
          <Link to={`/events/${e.id}/guests`} className="ev-link">
            Xem tất cả
          </Link>
        )}
      </header>
      <div className="ev-stats">
        <div className="ev-stat">
          <strong>{e.guestStats.going}</strong>
          <span>Tham dự</span>
        </div>
        <div className="ev-stat">
          <strong>{e.guestStats.maybe}</strong>
          <span>Có thể</span>
        </div>
        <div className="ev-stat">
          <strong>{e.guestStats.invited}</strong>
          <span>Đã mời</span>
        </div>
      </div>
      <p className="ev-hint">
        {e.capacity === null
          ? `${e.registeredCount} chỗ đã giữ · không giới hạn`
          : `${e.registeredCount} / ${e.capacity} chỗ đã giữ · còn ${e.seatsLeft ?? 0}`}
        {e.waitlistCount > 0 && ` · ${e.waitlistCount} đang chờ`}
      </p>
    </section>
  );
}

/** Ô "Tham gia sự kiện" của người xem (Figma "Event Actions": RSVP + chia sẻ). */
function RegisterActions({
  event: e,
  onChange,
}: {
  event: EventDetail;
  onChange: (e: EventDetail) => void;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [guests, setGuests] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = e.myRegistration;
  const full = e.seatsLeft === 0 || (e.seatsLeft !== null && guests > e.seatsLeft);
  const canLeave = e.phase === 'upcoming' && e.status === 'published';

  async function run(fn: () => Promise<EventDetail>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await fn());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Có lỗi, vui lòng thử lại');
    } finally {
      setBusy(false);
    }
  }
  const leave = (text: string) => {
    if (!window.confirm(text)) return;
    void run(() => eventsApi.unregister(e.id));
  };

  let body;
  if (mine?.status === 'registered') {
    body = (
      <>
        <div className="ev-actions">
          <span className="ev-going">
            <Icon name="check" size={18} aria-hidden /> Bạn đã đăng ký · {mine.guestCount} người
          </span>
          <ShareButton id={e.id} iconOnly />
        </div>
        <div className="ev-actions ev-actions--links">
          {e.phase !== 'ended' && (
            <a href={calendarUrl(e)} target="_blank" rel="noreferrer noopener" className="ev-link">
              Thêm vào Google Calendar
            </a>
          )}
          {canLeave && (
            <button
              type="button"
              className="ev-link ev-link--muted"
              disabled={busy}
              onClick={() => leave('Hủy đăng ký sự kiện này?')}
            >
              Hủy đăng ký
            </button>
          )}
        </div>
      </>
    );
  } else if (mine?.status === 'waitlisted') {
    body = (
      <>
        <p className="ev-wait">
          Bạn đang ở vị trí <strong>#{mine.waitlistPosition}</strong> trong danh sách chờ (
          {mine.guestCount} người). Có người hủy, bạn sẽ được đôn lên và nhận thông báo.
        </p>
        <div className="ev-actions">
          {canLeave && (
            <button
              type="button"
              className="ev-btn ev-btn--grow"
              disabled={busy}
              onClick={() => leave('Rời danh sách chờ?')}
            >
              Rời danh sách chờ
            </button>
          )}
          <ShareButton id={e.id} iconOnly />
        </div>
      </>
    );
  } else if (e.status === 'cancelled' || e.phase === 'ended' || !e.registrationOpen) {
    body = (
      <div className="ev-actions">
        <span className="ev-closed">
          {e.status === 'cancelled'
            ? 'Sự kiện đã bị hủy.'
            : e.phase === 'ended'
              ? 'Sự kiện đã kết thúc.'
              : 'Đã hết hạn đăng ký.'}
        </span>
        <ShareButton id={e.id} iconOnly />
      </div>
    );
  } else {
    body = (
      <>
        <div className="ev-actions">
          <label className="ev-pill-select">
            <span className="sr-only">Số người tham dự</span>
            <select value={guests} onChange={(ev) => setGuests(Number(ev.target.value))}>
              {Array.from({ length: MAX_GUESTS }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n} người
                </option>
              ))}
            </select>
            <Icon name="chevronDown" size={18} aria-hidden />
          </label>
          <button
            type="button"
            className="ev-btn ev-btn--primary ev-btn--grow"
            disabled={busy}
            onClick={() =>
              user
                ? void run(() => eventsApi.register(e.id, guests))
                : navigate('/login', { state: { from: location.pathname } })
            }
          >
            {busy
              ? 'Đang gửi…'
              : !user
                ? 'Đăng nhập để đăng ký'
                : full
                  ? 'Vào danh sách chờ'
                  : 'Đăng ký tham dự'}
          </button>
          <ShareButton id={e.id} iconOnly />
        </div>
        <p className="ev-hint">
          {full
            ? 'Không đủ chỗ cho số người bạn chọn. Bạn sẽ vào danh sách chờ và được báo khi có chỗ.'
            : 'Miễn phí. Bạn có thể hủy trước khi sự kiện bắt đầu.'}
          {e.registrationDeadline &&
            ` Hạn đăng ký: ${formatDateTime(e.registrationDeadline, e.timezone)}.`}
        </p>
      </>
    );
  }

  return (
    <>
      {body}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
