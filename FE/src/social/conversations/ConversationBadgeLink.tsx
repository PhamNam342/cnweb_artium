import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/auth-context';
import { Icon } from '../../components/Icon';
import { useRealtimeConnected, useRealtimeEvent } from '../../lib/use-realtime';
import { conversationsApi } from './conversations-api';

const POLL_MS = 15_000;
const POLL_CONNECTED_MS = 120_000;

export function ConversationBadgeLink() {
  const { user } = useAuth();
  const userId = user?.id;
  const [count, setCount] = useState(0);
  const [tick, setTick] = useState(0);
  const connected = useRealtimeConnected();
  // Tin mới / đã đọc ở tab khác => tải lại số hội thoại chưa đọc ngay.
  useRealtimeEvent((e) => {
    if (
      e.type === 'message.created' ||
      e.type === 'conversation.read' ||
      e.type === 'message.deleted'
    )
      setTick((t) => t + 1);
  });

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      void conversationsApi
        .unreadCount(controller.signal)
        .then((result) => setCount(result.count))
        .catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, connected ? POLL_CONNECTED_MS : POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId, tick, connected]);

  if (!user) return null;
  return (
    <Link
      to="/messages"
      className="messages-link"
      aria-label={count > 0 ? `Tin nhắn (${count} hội thoại chưa đọc)` : 'Tin nhắn'}
      title="Tin nhắn"
    >
      <Icon name="messages" size={22} />
      {count > 0 && <span className="messages-link__badge">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}
