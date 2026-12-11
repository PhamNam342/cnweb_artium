import { API_BASE, getAccessToken, refreshAccessToken } from './api';

/** Sự kiện server đẩy xuống (chỉ mang id — dữ liệu vẫn lấy qua REST). Khớp be/apps/social/src/realtime. */
export type RealtimeEvent =
  | { type: 'message.created'; conversationId: string; messageId: string; senderId: string }
  | { type: 'message.updated'; conversationId: string; messageId: string }
  | { type: 'message.deleted'; conversationId: string; messageId: string }
  | { type: 'conversation.read'; conversationId: string; userId: string; messageId: string }
  | { type: 'typing'; conversationId: string; userId: string }
  | { type: 'notification.created'; notificationId?: string };

export type RealtimeStatus = 'idle' | 'connecting' | 'open' | 'closed';
type Listener = (e: RealtimeEvent) => void;

/** Server đóng với mã này khi token sai / hết hạn => làm mới token rồi nối lại. */
const CLOSE_UNAUTHORIZED = 4401;
const MAX_BACKOFF_MS = 30_000;
const PING_MS = 25_000;
const EVENT_TYPES = new Set<RealtimeEvent['type']>([
  'message.created',
  'message.updated',
  'message.deleted',
  'conversation.read',
  'typing',
  'notification.created',
]);

/** ws(s)://<máy>/api/realtime, suy ra từ API_BASE (tương đối hoặc tuyệt đối). */
export function realtimeUrl(): string {
  const url = new URL(`${API_BASE}/realtime`, window.location.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

/**
 * Một kết nối WebSocket dùng chung cho cả app (tin nhắn, đang gõ, thông báo).
 * Tự nối lại (chờ tăng dần tới 30 giây), tự làm mới token khi server báo hết hạn.
 * Khi mất kết nối, các màn hình vẫn tự tải lại định kỳ như trước (xem useRealtimeConnected).
 */
class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<() => void>();
  private _status: RealtimeStatus = 'idle';
  private wanted = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;

  get status(): RealtimeStatus {
    return this._status;
  }

  start(): void {
    if (this.wanted) return;
    this.wanted = true;
    this.attempt = 0;
    this.open();
  }

  stop(): void {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    this.teardown();
    this.setStatus('idle');
  }

  /** Gửi lại token (sau khi app tự làm mới token) trên kết nối hiện có. */
  reauth(): void {
    const token = getAccessToken();
    if (token && this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ type: 'auth', token }));
  }

  sendTyping(conversationId: string): void {
    if (this._status === 'open' && this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ type: 'typing', conversationId }));
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onStatus(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private open(): void {
    const token = getAccessToken();
    if (!this.wanted || !token || typeof WebSocket === 'undefined') return;
    this.teardown();
    this.setStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(realtimeUrl());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: getAccessToken() ?? token }));
    ws.onmessage = (m: MessageEvent<string>) => {
      let data: { type?: string };
      try {
        data = JSON.parse(m.data) as { type?: string };
      } catch {
        return;
      }
      if (data.type === 'ready') {
        this.attempt = 0;
        this.setStatus('open');
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send('{"type":"ping"}');
        }, PING_MS);
        return;
      }
      if (data.type && EVENT_TYPES.has(data.type as RealtimeEvent['type'])) {
        for (const fn of [...this.listeners]) fn(data as RealtimeEvent);
      }
    };
    ws.onclose = (e: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.pingTimer);
      this.setStatus('closed');
      if (!this.wanted) return;
      if (e.code === CLOSE_UNAUTHORIZED) {
        void refreshAccessToken().then((ok) => {
          if (ok) this.open();
          else this.stop();
        });
        return;
      }
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (!this.wanted) return;
    const delay = Math.min(1000 * 2 ** this.attempt, MAX_BACKOFF_MS);
    this.attempt += 1;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  private teardown(): void {
    clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      ws.onopen = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
    }
  }

  private setStatus(s: RealtimeStatus): void {
    if (this._status === s) return;
    this._status = s;
    for (const fn of [...this.statusListeners]) fn();
  }
}

export const realtime = new RealtimeClient();
