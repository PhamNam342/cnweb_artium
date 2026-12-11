import { useEffect, useRef, useSyncExternalStore } from 'react';
import { realtime, type RealtimeEvent } from './realtime';

/** Nghe sự kiện realtime; handler mới nhất luôn được dùng (không cần useCallback). */
export function useRealtimeEvent(handler: (e: RealtimeEvent) => void): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => realtime.subscribe((e) => ref.current(e)), []);
}

/** true khi WebSocket đang mở — dùng để giãn nhịp tải lại định kỳ (chỉ còn là lưới an toàn). */
export function useRealtimeConnected(): boolean {
  return useSyncExternalStore(
    (cb) => realtime.onStatus(cb),
    () => realtime.status === 'open',
    () => false,
  );
}
