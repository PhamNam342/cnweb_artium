import type { EntityManager } from 'typeorm';

/** Kênh Postgres LISTEN/NOTIFY dùng để đẩy sự kiện realtime tới các instance social. */
export const REALTIME_CHANNEL = 'social_realtime';

/**
 * Sự kiện gửi xuống trình duyệt qua WebSocket. Chỉ mang id — trình duyệt tự gọi REST để lấy dữ liệu,
 * nên quyền xem và dữ liệu riêng của từng người luôn đi qua đúng một đường như trước.
 */
export type RealtimeEvent =
  | {
      type: 'message.created';
      conversationId: string;
      messageId: string;
      senderId: string;
    }
  | { type: 'message.updated'; conversationId: string; messageId: string }
  | { type: 'message.deleted'; conversationId: string; messageId: string }
  | {
      type: 'conversation.read';
      conversationId: string;
      userId: string;
      messageId: string;
    }
  | { type: 'typing'; conversationId: string; userId: string }
  | { type: 'notification.created'; notificationId?: string };

/** Gói tin trên kênh NOTIFY: gửi tới danh sách user, trừ `except` (vd. người đang gõ). */
export interface RealtimeEnvelope {
  users: string[];
  except?: string;
  event: RealtimeEvent;
}

/**
 * Phát sự kiện tới mọi người đang ở trong cuộc trò chuyện. Gọi TRONG transaction của thay đổi:
 * Postgres chỉ giao NOTIFY khi transaction commit (rollback thì không giao), nên trình duyệt
 * không bao giờ thấy sự kiện của dữ liệu chưa lưu.
 */
export async function publishToConversation(
  m: Pick<EntityManager, 'query'>,
  conversationId: string,
  event: RealtimeEvent,
  except?: string,
): Promise<void> {
  await m.query(
    `SELECT pg_notify($1, json_build_object(
        'users', (SELECT COALESCE(json_agg(user_id), '[]'::json) FROM conversation_participants
                   WHERE conversation_id = $2 AND left_at IS NULL),
        'except', $3::text,
        'event', $4::json)::text)`,
    [REALTIME_CHANNEL, conversationId, except ?? null, JSON.stringify(event)],
  );
}

/** Phát sự kiện tới một user (vd. có thông báo mới). Cùng quy tắc commit như trên. */
export async function publishToUser(
  m: Pick<EntityManager, 'query'>,
  userId: string,
  event: RealtimeEvent,
): Promise<void> {
  const envelope: RealtimeEnvelope = { users: [userId], event };
  await m.query(`SELECT pg_notify($1, $2)`, [
    REALTIME_CHANNEL,
    JSON.stringify(envelope),
  ]);
}
