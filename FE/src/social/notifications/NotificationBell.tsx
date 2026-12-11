import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/auth-context';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { ApiError } from '../../lib/api';
import { relativeTime } from '../comments/utils';
import { notificationsApi } from '../social-api';
import { UNKNOWN_USER_NAME, type NotificationItem } from '../types';
import { resolveNotificationPath } from './notification-route';
import { useRealtimeConnected, useRealtimeEvent } from '../../lib/use-realtime';

/** Tải lại định kỳ: chậm khi WebSocket đang mở (chỉ còn là lưới an toàn), nhanh khi mất kết nối. */
const POLL_MS = 30_000;
const POLL_CONNECTED_MS = 180_000;
const LIST_PAGE_SIZE = 20;

export function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const wrapRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchUnreadCount = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await notificationsApi.unreadCount(signal);
      setUnreadCount(res.count);
    } catch {
      // Bỏ qua lỗi mạng nền khi poll badge
    }
  }, []);

  const connected = useRealtimeConnected();
  useRealtimeEvent((e) => {
    if (e.type === 'notification.created') void fetchUnreadCount();
  });

  useEffect(() => {
    if (!user) return;
    const ctrl = new AbortController();
    notificationsApi.unreadCount(ctrl.signal).then(
      (res) => setUnreadCount(res.count),
      () => undefined,
    );

    const timer = window.setInterval(
      () => {
        void fetchUnreadCount();
      },
      connected ? POLL_CONNECTED_MS : POLL_MS,
    );

    const onFocus = () => {
      void fetchUnreadCount();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchUnreadCount();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, fetchUnreadCount, connected]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    notificationsApi.list({ page: 1, pageSize: LIST_PAGE_SIZE }, ctrl.signal).then(
      (res) => {
        setItems(res.items);
        setError(null);
        setLoading(false);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted) {
          setError(e instanceof ApiError ? e.message : 'Không tải được thông báo');
          setLoading(false);
        }
      },
    );
    return () => ctrl.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  const badgeText = unreadCount > 9 ? '9+' : String(unreadCount);

  async function onMarkAllRead() {
    if (busyAll || unreadCount === 0) return;
    setBusyAll(true);
    try {
      await notificationsApi.markAllRead();
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((x) => (x.readAt ? x : { ...x, readAt: nowIso })));
      setUnreadCount(0);
    } catch (e: unknown) {
      setError(e instanceof ApiError ? e.message : 'Không đánh dấu được tất cả đã đọc');
    } finally {
      setBusyAll(false);
    }
  }

  function onSelect(item: NotificationItem) {
    if (!item.readAt) {
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, readAt: nowIso } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
      void notificationsApi
        .markRead(item.id)
        .then((res) => setUnreadCount(res.unreadCount))
        .catch(() => undefined);
    }
    setOpen(false);
    navigate(resolveNotificationPath(item));
  }

  function toggleOpen() {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setLoading(true);
        setError(null);
      }
      return next;
    });
  }

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className="notif-btn"
        aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggleOpen}
      >
        <Icon name="bell" size={22} />
        {unreadCount > 0 && <span className="notif-badge">{badgeText}</span>}
      </button>

      {open && (
        <div className="notif-dropdown" role="dialog" aria-label="Thông báo">
          <div className="notif-dropdown__head">
            <strong>Thông báo</strong>
            <button
              type="button"
              className="notif-dropdown__mark-all"
              disabled={busyAll || unreadCount === 0}
              onClick={() => void onMarkAllRead()}
            >
              Đánh dấu tất cả đã đọc
            </button>
          </div>

          <div className="notif-dropdown__body">
            {loading && <p className="notif-empty">Đang tải thông báo...</p>}
            {!loading && error && (
              <p className="notif-empty notif-empty--error" role="alert">
                {error}
              </p>
            )}
            {!loading && !error && items.length === 0 && (
              <p className="notif-empty">Chưa có thông báo nào</p>
            )}
            {!loading && !error && items.length > 0 && (
              <ul className="notif-list">
                {items.map((n) => {
                  const actorName = n.actor?.fullName?.trim() || UNKNOWN_USER_NAME;
                  const unread = !n.readAt;
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        className={`notif-item${unread ? ' notif-item--unread' : ''}`}
                        onClick={() => onSelect(n)}
                      >
                        <Avatar name={actorName} url={n.actor?.avatarUrl} size={40} />
                        <span className="notif-item__content">
                          <span className="notif-item__title">
                            {n.title}
                            {n.type === 'social.reaction.created' && n.body ? (
                              <>
                                {' '}
                                <em>{n.body}</em>
                              </>
                            ) : null}
                          </span>
                          {n.type !== 'social.reaction.created' && n.body && (
                            <span className="notif-item__body">{n.body}</span>
                          )}
                          <span className="notif-item__time">{relativeTime(n.createdAt)}</span>
                        </span>
                        {unread && <span className="notif-item__dot" aria-label="Chưa đọc" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
