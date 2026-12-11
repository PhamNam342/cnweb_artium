import { useEffect } from 'react';
import { useAuth } from '../auth/auth-context';
import { realtime } from '../lib/realtime';

/** Mở WebSocket khi đã đăng nhập, đóng khi đăng xuất; gửi lại token mỗi khi phiên được làm mới. */
export function RealtimeConnector() {
  const { status, user } = useAuth();
  const userId = status === 'authenticated' ? user?.id : undefined;

  useEffect(() => {
    if (!userId) return;
    realtime.start();
    return () => realtime.stop();
  }, [userId]);

  // user đổi object mỗi lần refresh token => gửi token mới trên kết nối đang mở.
  useEffect(() => {
    if (userId) realtime.reauth();
  }, [user, userId]);

  return null;
}
