import type { AccessTokenPayload } from '@app/common';
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { DataSource } from 'typeorm';
import { WebSocket, WebSocketServer } from 'ws';
import {
  publishToConversation,
  REALTIME_CHANNEL,
  type RealtimeEnvelope,
} from './realtime-events';

/** Đường dẫn WebSocket (qua gateway: ws(s)://<web>/api/realtime). */
export const REALTIME_PATH = '/api/realtime';

/** Mã đóng kết nối riêng: trình duyệt gặp 4401 thì làm mới access token rồi kết nối lại. */
export const CLOSE_UNAUTHORIZED = 4401;
const AUTH_TIMEOUT_MS = 10_000;
const HEARTBEAT_MS = 30_000;
const TYPING_MIN_GAP_MS = 2_000;
const MAX_CLIENT_MESSAGE_BYTES = 2_048;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Client {
  ws: WebSocket;
  userId: string | null;
  alive: boolean;
  lastTyping: number;
  expiryTimer?: NodeJS.Timeout;
}

/** Kết nối pg giữ riêng cho LISTEN (lấy từ pool của TypeORM). */
interface PgListenClient {
  query(sql: string): Promise<unknown>;
  on(
    event: 'notification',
    cb: (msg: { channel: string; payload?: string }) => void,
  ): void;
  on(event: 'error', cb: (err: Error) => void): void;
  removeAllListeners(): void;
  release(destroy?: boolean): void;
}

/**
 * Tin nhắn / thông báo thời gian thực (WebSocket thuần, thư viện `ws`).
 *
 * - Trình duyệt mở `ws(s)://…/api/realtime`, gửi `{type:"auth", token}` trong 10 giây đầu.
 *   Token hết hạn thì server đóng với mã 4401; trình duyệt làm mới token rồi nối lại.
 * - Server chỉ đẩy sự kiện (id), dữ liệu vẫn lấy qua REST.
 * - Sự kiện đi qua Postgres LISTEN/NOTIFY: chỉ giao sau khi transaction commit, và chạy đúng
 *   cả khi có nhiều instance social (mỗi instance LISTEN rồi đẩy cho người đang nối vào mình).
 * - Trình duyệt → server chỉ có `typing` (đang gõ) và `ping`.
 */
@Injectable()
export class RealtimeGateway
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger('Realtime');
  private readonly wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_CLIENT_MESSAGE_BYTES,
  });
  private readonly byUser = new Map<string, Set<Client>>();
  private heartbeat?: NodeJS.Timeout;
  private listener: PgListenClient | null = null;
  private reconnectTimer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly jwt: JwtService,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const server = this.adapterHost.httpAdapter.getHttpServer() as Server;
    server.on(
      'upgrade',
      (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        const path = (req.url ?? '').split('?')[0];
        // Service này không có WebSocket nào khác: đóng luôn để client không treo chờ.
        if (path !== REALTIME_PATH) {
          socket.destroy();
          return;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
      },
    );
    this.heartbeat = setInterval(() => this.sweep(), HEARTBEAT_MS);
    await this.listen();
  }

  /**
   * Trả kết nối LISTEN về pool TRƯỚC khi TypeORM đóng pool (đóng pool sẽ chờ mọi kết nối
   * đang mượn — giữ lại thì tắt app bị treo).
   */
  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearInterval(this.heartbeat);
    clearTimeout(this.reconnectTimer);
    for (const ws of this.wss.clients) ws.close(1001, 'server shutdown');
    this.wss.close();
    if (this.listener) {
      this.listener.removeAllListeners();
      this.listener.release(true);
      this.listener = null;
    }
    await Promise.resolve();
  }

  /** Số kết nối đã xác thực (để kiểm thử / theo dõi). */
  connectionCount(userId?: string): number {
    if (userId) return this.byUser.get(userId)?.size ?? 0;
    let n = 0;
    for (const set of this.byUser.values()) n += set.size;
    return n;
  }

  /* ------------------------------------------------------------ kết nối */

  private accept(ws: WebSocket): void {
    const client: Client = { ws, userId: null, alive: true, lastTyping: 0 };
    const authTimer = setTimeout(() => {
      if (!client.userId) ws.close(CLOSE_UNAUTHORIZED, 'auth timeout');
    }, AUTH_TIMEOUT_MS);

    ws.on('pong', () => (client.alive = true));
    ws.on('message', (raw: Buffer, isBinary: boolean) => {
      client.alive = true;
      if (isBinary) return;
      void this.onMessage(client, raw.toString('utf8'), authTimer);
    });
    ws.on('close', () => {
      clearTimeout(authTimer);
      this.drop(client);
    });
    ws.on('error', () => this.drop(client));
  }

  private async onMessage(
    client: Client,
    text: string,
    authTimer: NodeJS.Timeout,
  ): Promise<void> {
    let msg: { type?: unknown; token?: unknown; conversationId?: unknown };
    try {
      msg = JSON.parse(text) as typeof msg;
    } catch {
      return;
    }
    if (msg.type === 'auth' && typeof msg.token === 'string') {
      await this.authenticate(client, msg.token, authTimer);
      return;
    }
    if (!client.userId) return;
    if (msg.type === 'ping') {
      this.send(client.ws, { type: 'pong' });
      return;
    }
    if (msg.type === 'typing' && typeof msg.conversationId === 'string') {
      await this.typing(client, msg.conversationId);
    }
  }

  private async authenticate(
    client: Client,
    token: string,
    authTimer: NodeJS.Timeout,
  ): Promise<void> {
    let payload: AccessTokenPayload & { exp?: number };
    try {
      payload = await this.jwt.verifyAsync<
        AccessTokenPayload & { exp?: number }
      >(token);
    } catch {
      client.ws.close(CLOSE_UNAUTHORIZED, 'invalid token');
      return;
    }
    clearTimeout(authTimer);
    // Đổi token (gửi auth lần nữa) trên cùng kết nối: gỡ khỏi user cũ trước.
    this.drop(client, false);
    client.userId = payload.sub;
    let set = this.byUser.get(payload.sub);
    if (!set) this.byUser.set(payload.sub, (set = new Set()));
    set.add(client);
    clearTimeout(client.expiryTimer);
    if (payload.exp) {
      const ms = payload.exp * 1000 - Date.now();
      client.expiryTimer = setTimeout(
        () => client.ws.close(CLOSE_UNAUTHORIZED, 'token expired'),
        Math.max(ms, 0),
      );
    }
    this.send(client.ws, { type: 'ready' });
  }

  /** Báo "đang gõ" cho những người khác trong cuộc trò chuyện (chỉ khi mình là thành viên). */
  private async typing(client: Client, conversationId: string): Promise<void> {
    if (!UUID_RE.test(conversationId) || !client.userId) return;
    const now = Date.now();
    if (now - client.lastTyping < TYPING_MIN_GAP_MS) return;
    client.lastTyping = now;
    const [p] = await this.ds.query<{ ok: number }[]>(
      `SELECT 1 AS ok FROM conversation_participants
        WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [conversationId, client.userId],
    );
    if (!p) return;
    await publishToConversation(
      this.ds,
      conversationId,
      { type: 'typing', conversationId, userId: client.userId },
      client.userId,
    );
  }

  private drop(client: Client, clearExpiry = true): void {
    if (clearExpiry) clearTimeout(client.expiryTimer);
    if (!client.userId) return;
    const set = this.byUser.get(client.userId);
    set?.delete(client);
    if (set && set.size === 0) this.byUser.delete(client.userId);
  }

  /** Ping định kỳ; kết nối không trả lời (mạng rớt) bị đóng để giải phóng. */
  private sweep(): void {
    for (const set of this.byUser.values()) {
      for (const c of set) {
        if (!c.alive) {
          c.ws.terminate();
          this.drop(c);
          continue;
        }
        c.alive = false;
        c.ws.ping();
      }
    }
  }

  /* ------------------------------------------------------------ Postgres LISTEN */

  private async listen(): Promise<void> {
    if (this.stopped) return;
    try {
      const pool = (
        this.ds.driver as unknown as {
          master: { connect(): Promise<PgListenClient> };
        }
      ).master;
      const conn = await pool.connect();
      conn.on('notification', (m) => {
        if (m.channel === REALTIME_CHANNEL && m.payload)
          this.dispatch(m.payload);
      });
      conn.on('error', (err) => {
        this.logger.warn(`Mất kết nối LISTEN: ${err.message}`);
        conn.removeAllListeners();
        conn.release(true);
        if (this.listener === conn) this.listener = null;
        this.scheduleReconnect();
      });
      await conn.query(`LISTEN ${REALTIME_CHANNEL}`);
      this.listener = conn;
    } catch (e) {
      this.logger.warn(`Không LISTEN được: ${(e as Error).message}`);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.listen(), 3_000);
  }

  private dispatch(payload: string): void {
    let env: RealtimeEnvelope;
    try {
      env = JSON.parse(payload) as RealtimeEnvelope;
    } catch {
      return;
    }
    const data = JSON.stringify(env.event);
    for (const userId of env.users ?? []) {
      if (userId === env.except) continue;
      for (const c of this.byUser.get(userId) ?? []) this.sendRaw(c.ws, data);
    }
  }

  private send(ws: WebSocket, obj: object): void {
    this.sendRaw(ws, JSON.stringify(obj));
  }

  private sendRaw(ws: WebSocket, data: string): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
}
