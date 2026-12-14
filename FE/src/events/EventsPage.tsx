import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { Icon } from '../components/Icon';
import { ApiError } from '../lib/api';
import { EventCard } from './EventCard';
import { EventFormModal } from './EventFormModal';
import { ArtworkPickerModal, EventMenu, GuestsButton, ShareButton } from './EventManage';
import { eventsApi } from './events-api';
import { EVENT_TYPE_LABEL, REGISTRATION_LABEL } from './labels';
import type { EventDetail, EventSummary, EventType, MyRegistration } from './types';

type When = 'upcoming' | 'past' | 'mine';
const WHEN_LABEL: Record<When, string> = {
  upcoming: 'Sắp diễn ra',
  past: 'Đã diễn ra',
  mine: 'Tôi đã đăng ký',
};
const TYPES = Object.keys(EVENT_TYPE_LABEL) as EventType[];

/**
 * Trang /events theo Figma "Events - Default": thẻ "Sự kiện của bạn" (nghệ sĩ) + thẻ "Khám phá sự kiện"
 * (lọc thời gian, loại, tìm kiếm). `?create=1` mở sẵn modal tạo sự kiện.
 */
export function EventsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const isSeller = user?.role === 'seller';
  const creating = isSeller && params.get('create') === '1';

  const setCreating = (on: boolean) => {
    const next = new URLSearchParams(params);
    if (on) next.set('create', '1');
    else next.delete('create');
    setParams(next, { replace: true });
  };

  return (
    <div className="ev-page">
      {isSeller && <YourEvents onCreate={() => setCreating(true)} />}
      <DiscoverEvents />
      {creating && (
        <EventFormModal
          onClose={() => setCreating(false)}
          onSaved={(e) => navigate(`/events/${e.id}`)}
        />
      )}
    </div>
  );
}

/* ----------------------------- Sự kiện của bạn ----------------------------- */

function YourEvents({ onCreate }: { onCreate: () => void }) {
  const [items, setItems] = useState<EventSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EventDetail | null>(null);
  const [picking, setPicking] = useState<EventDetail | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.mine(undefined, 1, ctrl.signal).then(
      (res) => setItems(res.items),
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện của bạn');
      },
    );
    return () => ctrl.abort();
  }, [version]);

  const refresh = () => setVersion((v) => v + 1);
  const openWith = (id: string, set: (e: EventDetail) => void) =>
    void eventsApi
      .get(id)
      .then(set, (e: unknown) =>
        setError(e instanceof ApiError ? e.message : 'Không mở được sự kiện'),
      );

  return (
    <section className="ev-section" aria-labelledby="your-events">
      <header className="ev-section__head">
        <h2 id="your-events" className="ev-section__title">
          Sự kiện của bạn
        </h2>
        {items && items.length > 0 && <CreateButton onClick={onCreate} />}
      </header>
      {error && <p className="alert alert--error">{error}</p>}
      {!items ? (
        <p className="field__hint ev-section__pad">Đang tải…</p>
      ) : items.length === 0 ? (
        <div className="ev-empty">
          <p className="ev-empty__title">Chưa có sự kiện nào</p>
          <p className="ev-empty__desc">
            Tạo và quản lý triển lãm, buổi khai mạc hay các sự kiện nghệ thuật sắp tới
          </p>
          <CreateButton onClick={onCreate} />
        </div>
      ) : (
        <div className="ev-grid-cards">
          {items.map((e) => (
            <EventCard
              key={e.id}
              event={e}
              actions={
                <>
                  <GuestsButton id={e.id} />
                  <ShareButton id={e.id} />
                  <EventMenu
                    event={e}
                    onEdit={() => openWith(e.id, setEditing)}
                    onArtworks={() => openWith(e.id, setPicking)}
                    onChanged={refresh}
                    onRemoved={refresh}
                  />
                </>
              }
            />
          ))}
        </div>
      )}
      {editing && (
        <EventFormModal
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      {picking && (
        <ArtworkPickerModal
          event={picking}
          onClose={() => setPicking(null)}
          onSaved={() => setPicking(null)}
        />
      )}
    </section>
  );
}

function CreateButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ev-create" onClick={onClick}>
      <span className="ev-create__icon" aria-hidden>
        <Icon name="plus" size={14} strokeWidth={2.6} />
      </span>
      Tạo sự kiện
    </button>
  );
}

/* ----------------------------- Khám phá sự kiện ----------------------------- */

function DiscoverEvents() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  // Khách không có mục "Tôi đã đăng ký"
  const whens: When[] = user ? ['upcoming', 'past', 'mine'] : ['upcoming', 'past'];
  const when = whens.find((w) => w === params.get('when')) ?? 'upcoming';
  const type = TYPES.find((t) => t === params.get('type'));
  const [text, setText] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(text.trim());

  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(id);
  }, [text]);

  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  return (
    <section className="ev-section" aria-labelledby="discover-events">
      <header className="ev-section__head">
        <h2 id="discover-events" className="ev-section__title">
          Khám phá sự kiện
        </h2>
      </header>
      <div className="ev-toolbar">
        <div className="ev-toolbar__filters">
          <label className="ev-pill-select">
            <span className="sr-only">Thời gian</span>
            <select
              value={when}
              onChange={(e) =>
                set({ when: e.target.value === 'upcoming' ? undefined : e.target.value })
              }
            >
              {whens.map((w) => (
                <option key={w} value={w}>
                  {WHEN_LABEL[w]}
                </option>
              ))}
            </select>
            <Icon name="chevronDown" size={18} aria-hidden />
          </label>
          {when !== 'mine' && (
            <label className="ev-pill-select">
              <span className="sr-only">Loại sự kiện</span>
              <select
                value={type ?? ''}
                onChange={(e) => set({ type: e.target.value || undefined })}
              >
                <option value="">Loại sự kiện</option>
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EVENT_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
              <Icon name="chevronDown" size={18} aria-hidden />
            </label>
          )}
        </div>
        {when !== 'mine' && (
          <label className="ev-search">
            <Icon name="search" size={22} aria-hidden />
            <input
              type="search"
              placeholder="Tìm theo tên sự kiện"
              aria-label="Tìm sự kiện"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
        )}
      </div>
      {when === 'mine' ? (
        <MyRegistrations />
      ) : (
        <EventGrid key={`${when}|${type ?? ''}|${q}`} when={when} type={type} q={q} />
      )}
    </section>
  );
}

function EventGrid({ when, type, q }: { when: 'upcoming' | 'past'; type?: EventType; q: string }) {
  const [items, setItems] = useState<EventSummary[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.list({ when, type, q, page: 1, pageSize: 12 }, ctrl.signal).then(
      (res) => {
        setItems(res.items);
        setTotalPages(res.totalPages);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện');
      },
    );
    return () => ctrl.abort();
  }, [when, type, q]);

  async function more() {
    setLoadingMore(true);
    try {
      const res = await eventsApi.list({ when, type, q, page: page + 1, pageSize: 12 });
      setItems((prev) => [...(prev ?? []), ...res.items]);
      setPage(page + 1);
      setTotalPages(res.totalPages);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện');
    } finally {
      setLoadingMore(false);
    }
  }

  if (error) return <p className="alert alert--error">{error}</p>;
  if (!items) return <p className="field__hint ev-section__pad">Đang tải…</p>;
  if (items.length === 0) {
    return (
      <div className="ev-empty">
        <p className="ev-empty__title">
          {q || type
            ? 'Không có sự kiện nào khớp bộ lọc'
            : when === 'upcoming'
              ? 'Chưa có sự kiện sắp diễn ra'
              : 'Chưa có sự kiện nào đã diễn ra'}
        </p>
      </div>
    );
  }
  return (
    <>
      <div className="ev-grid-cards">
        {items.map((e) => (
          <EventCard key={e.id} event={e} />
        ))}
      </div>
      {page < totalPages && (
        <button
          type="button"
          className="btn btn--outline ev-more-btn"
          disabled={loadingMore}
          onClick={() => void more()}
        >
          {loadingMore ? 'Đang tải…' : 'Xem thêm'}
        </button>
      )}
    </>
  );
}

function MyRegistrations() {
  const [items, setItems] = useState<
    { registration: MyRegistration; event: EventSummary }[] | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    eventsApi.myRegistrations('upcoming', 1, ctrl.signal).then(
      (res) => setItems(res.items),
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được sự kiện');
      },
    );
    return () => ctrl.abort();
  }, []);

  if (error) return <p className="alert alert--error">{error}</p>;
  if (!items) return <p className="field__hint ev-section__pad">Đang tải…</p>;
  if (items.length === 0) {
    return (
      <div className="ev-empty">
        <p className="ev-empty__title">Bạn chưa đăng ký sự kiện sắp tới nào</p>
      </div>
    );
  }
  return (
    <div className="ev-grid-cards">
      {items.map(({ event, registration: r }) => (
        <EventCard
          key={event.id}
          event={event}
          note={
            r.status === 'waitlisted' && r.waitlistPosition
              ? `Chờ chỗ · vị trí ${r.waitlistPosition}`
              : `${REGISTRATION_LABEL[r.status]} · ${r.guestCount} người`
          }
        />
      ))}
    </div>
  );
}
