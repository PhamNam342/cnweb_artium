import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { AppHeader } from '../components/AppHeader';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { EventMain, GuestStatsPanel } from './EventDetailPage';
import { ShareButton } from './EventManage';
import { calendarUrl, errorText } from './event-utils';
import { eventsApi } from './events-api';
import { formatDateTime, MAX_GUESTS } from './labels';
import type { Invitation, InviteRsvp } from './types';

type Answer = Exclude<InviteRsvp, 'pending'>;
const ANSWERS: { id: Answer; label: string }[] = [
  { id: 'going', label: 'Tham dự' },
  { id: 'maybe', label: 'Có thể' },
  { id: 'not_going', label: 'Không tham dự' },
];

/**
 * /events/rsvp/:token — trang mở từ nút "Phản hồi ngay" trong email mời (không cần đăng nhập).
 * Theo Figma "Upcoming Events - Guest view": cột chi tiết sự kiện + ô "Event Actions" (RSVP ▾, chia sẻ)
 * + ô "Guests" (Tham dự / Có thể / Đã mời).
 */
export function EventRsvpPage() {
  const { token = '' } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState<Invitation | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guests, setGuests] = useState(1);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.invitation(token, ctrl.signal).then(setData, (e: unknown) => {
      if (ctrl.signal.aborted) return;
      if (e instanceof ApiError && e.status === 404) setMissing(true);
      else setError(errorText(e, 'Không mở được lời mời'));
    });
    return () => ctrl.abort();
  }, [token]);

  async function answer(a: Answer) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setData(await eventsApi.rsvp(token, a, a === 'going' ? guests : undefined));
      setSaved(true);
    } catch (e) {
      setError(errorText(e, 'Không gửi được phản hồi'));
    } finally {
      setBusy(false);
    }
  }

  const header = user ? (
    <AppHeader />
  ) : (
    <header className="pv-header">
      <Link to="/" className="logo" style={{ fontSize: 24 }}>
        ARTIUM
      </Link>
      <div className="ev-actions">
        <Link to="/login" className="ev-btn">
          Đăng nhập
        </Link>
        <Link to="/register" className="ev-btn ev-btn--primary">
          Bắt đầu
        </Link>
      </div>
    </header>
  );

  if (missing || (!data && error)) {
    return (
      <>
        {header}
        <main className="ev-page ev-public">
          <div className="ev-section">
            <div className="ev-empty">
              <p className="ev-empty__title">
                {missing ? 'Lời mời không còn hiệu lực' : 'Không mở được lời mời'}
              </p>
              <p className="ev-muted">
                {missing
                  ? 'Link không đúng, đã được gửi lại bằng link mới hoặc người tổ chức đã thu hồi lời mời.'
                  : error}
              </p>
              <Link to="/events" className="ev-create">
                Xem các sự kiện khác
              </Link>
            </div>
          </div>
        </main>
      </>
    );
  }
  if (!data) {
    return (
      <>
        {header}
        <p className="field__hint">Đang tải…</p>
      </>
    );
  }

  const e = data.event;
  const inv = data.invite;
  const reg = data.registration;
  const closed =
    e.status === 'cancelled'
      ? 'Sự kiện đã bị hủy.'
      : !e.registrationOpen
        ? e.phase === 'ended'
          ? 'Sự kiện đã kết thúc.'
          : 'Đã hết hạn phản hồi.'
        : null;
  const full = e.seatsLeft !== null && guests > e.seatsLeft;
  const current = ANSWERS.find((a) => a.id === inv.rsvp);

  return (
    <>
      {header}
      <main className="ev-page ev-public">
        {e.status === 'cancelled' && (
          <p className="alert alert--error" role="status">
            Sự kiện này đã bị hủy{e.cancelledAt ? ` lúc ${formatDateTime(e.cancelledAt)}` : ''}.
          </p>
        )}
        <div className="ev-detail">
          <EventMain event={e} />
          <aside className="ev-detail__side">
            <section className="ev-panel" aria-labelledby="rsvp-title">
              <h2 className="ev-panel__title" id="rsvp-title">
                Phản hồi lời mời
              </h2>
              <p className="ev-hint ev-rsvp__hello">
                Chào <strong>{inv.name || inv.email}</strong>, {e.organizer.fullName} mời bạn tham
                dự sự kiện này.
              </p>
              {closed ? (
                <div className="ev-actions">
                  <span className="ev-closed">{closed}</span>
                  <ShareButton id={e.id} iconOnly />
                </div>
              ) : (
                <div className="ev-actions">
                  {inv.rsvp !== 'going' && (
                    <label className="ev-pill-select">
                      <span className="sr-only">Số người tham dự</span>
                      <select
                        value={guests}
                        disabled={busy}
                        onChange={(ev) => setGuests(Number(ev.target.value))}
                      >
                        {Array.from({ length: MAX_GUESTS }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n}>
                            {n} người
                          </option>
                        ))}
                      </select>
                      <Icon name="chevronDown" size={18} aria-hidden />
                    </label>
                  )}
                  <label className="ev-pill-select ev-rsvp__select" data-answer={inv.rsvp}>
                    <span className="sr-only">Phản hồi</span>
                    <select
                      value={inv.rsvp === 'pending' ? '' : inv.rsvp}
                      disabled={busy}
                      onChange={(ev) => void answer(ev.target.value as Answer)}
                    >
                      {inv.rsvp === 'pending' && (
                        <option value="" disabled>
                          Phản hồi
                        </option>
                      )}
                      {ANSWERS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                    <Icon name="chevronDown" size={18} aria-hidden />
                  </label>
                  <ShareButton id={e.id} iconOnly />
                </div>
              )}
              <div role="status">
                {reg?.status === 'registered' && (
                  <div className="ev-actions">
                    <span className="ev-going">
                      <Icon name="check" size={18} aria-hidden /> Bạn đã có chỗ · {reg.guestCount}{' '}
                      người
                    </span>
                  </div>
                )}
                {reg?.status === 'waitlisted' && (
                  <p className="ev-wait">
                    Sự kiện đã hết chỗ — bạn đang ở vị trí <strong>#{reg.waitlistPosition}</strong>{' '}
                    trong danh sách chờ ({reg.guestCount} người). Có người hủy, bạn sẽ được đôn lên.
                  </p>
                )}
                {!reg && current && inv.rsvp !== 'going' && (
                  <p className="ev-hint">
                    Bạn đã trả lời “{current.label}”. Có thể đổi lại bất cứ lúc nào trước khi sự
                    kiện bắt đầu.
                  </p>
                )}
                {saved && <p className="ev-hint">Đã ghi nhận phản hồi của bạn.</p>}
              </div>
              {!closed && inv.rsvp !== 'going' && full && (
                <p className="ev-hint">
                  Không đủ chỗ cho {guests} người — chọn “Tham dự” bạn sẽ vào danh sách chờ.
                </p>
              )}
              {reg?.status === 'registered' && e.phase !== 'ended' && (
                <div className="ev-actions ev-actions--links">
                  <a
                    href={calendarUrl(e)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="ev-link"
                  >
                    Thêm vào Google Calendar
                  </a>
                </div>
              )}
              {!user && (
                <p className="ev-hint">
                  {inv.onArtium ? (
                    <>
                      <Link to="/login">Đăng nhập</Link> bằng {inv.email} để xem sự kiện trong mục
                      “Đã đăng ký”.
                    </>
                  ) : (
                    <>
                      Chưa có tài khoản? <Link to="/register">Tạo tài khoản Artium</Link> để theo
                      dõi nghệ sĩ và nhận thông báo sự kiện.
                    </>
                  )}
                </p>
              )}
              {error && (
                <p className="alert alert--error" role="alert">
                  {error}
                </p>
              )}
            </section>
            <GuestStatsPanel event={e} />
          </aside>
        </div>
      </main>
    </>
  );
}
