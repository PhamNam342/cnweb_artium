import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  token: 'tok-1' as string | null,
  refresh: vi.fn<() => Promise<boolean>>(),
}));
vi.mock('./api', () => ({
  API_BASE: '/api',
  getAccessToken: () => apiMock.token,
  refreshAccessToken: apiMock.refresh,
}));

class FakeWS {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWS[] = [];
  readyState = FakeWS.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeWS.instances.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.readyState = FakeWS.CLOSED;
  }
  // helpers
  serverOpen() {
    this.readyState = FakeWS.OPEN;
    this.onopen?.();
  }
  serverSend(obj: object) {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
  serverClose(code: number) {
    this.readyState = FakeWS.CLOSED;
    this.onclose?.({ code });
  }
}

describe('realtime client', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWS.instances = [];
    apiMock.token = 'tok-1';
    apiMock.refresh.mockReset();
    vi.stubGlobal('WebSocket', FakeWS);
    vi.resetModules();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('nối tới ws://…/api/realtime, gửi token, phát sự kiện cho người nghe; đăng xuất thì đóng', async () => {
    const { realtime, realtimeUrl } = await import('./realtime');
    expect(realtimeUrl()).toBe(`ws://${window.location.host}/api/realtime`);
    const got: unknown[] = [];
    const off = realtime.subscribe((e) => got.push(e));
    realtime.start();
    const ws = FakeWS.instances[0];
    ws.serverOpen();
    expect(JSON.parse(ws.sent[0])).toEqual({ type: 'auth', token: 'tok-1' });
    expect(realtime.status).toBe('connecting');
    ws.serverSend({ type: 'ready' });
    expect(realtime.status).toBe('open');

    ws.serverSend({
      type: 'message.created',
      conversationId: 'c1',
      messageId: 'm1',
      senderId: 'u2',
    });
    ws.serverSend({ type: 'la-gi-day' });
    expect(got).toEqual([
      { type: 'message.created', conversationId: 'c1', messageId: 'm1', senderId: 'u2' },
    ]);

    realtime.sendTyping('c1');
    expect(JSON.parse(ws.sent.at(-1)!)).toEqual({ type: 'typing', conversationId: 'c1' });
    off();
    realtime.stop();
    expect(ws.readyState).toBe(FakeWS.CLOSED);
    expect(realtime.status).toBe('idle');
  });

  it('mất mạng => nối lại sau 1s, 2s…; token hết hạn (4401) => làm mới token rồi nối lại ngay', async () => {
    const { realtime } = await import('./realtime');
    realtime.start();
    FakeWS.instances[0].serverOpen();
    FakeWS.instances[0].serverSend({ type: 'ready' });

    FakeWS.instances[0].serverClose(1006);
    expect(realtime.status).toBe('closed');
    vi.advanceTimersByTime(999);
    expect(FakeWS.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWS.instances).toHaveLength(2);
    FakeWS.instances[1].serverClose(1006);
    vi.advanceTimersByTime(1999);
    expect(FakeWS.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWS.instances).toHaveLength(3);

    apiMock.refresh.mockImplementation(() => {
      apiMock.token = 'tok-2';
      return Promise.resolve(true);
    });
    FakeWS.instances[2].serverOpen();
    FakeWS.instances[2].serverClose(4401);
    await vi.waitFor(() => expect(FakeWS.instances).toHaveLength(4));
    FakeWS.instances[3].serverOpen();
    expect(JSON.parse(FakeWS.instances[3].sent[0])).toEqual({ type: 'auth', token: 'tok-2' });
    realtime.stop();
  });

  it('làm mới token thất bại => dừng hẳn, không nối lại', async () => {
    const { realtime } = await import('./realtime');
    apiMock.refresh.mockResolvedValue(false);
    realtime.start();
    FakeWS.instances[0].serverOpen();
    FakeWS.instances[0].serverClose(4401);
    await vi.waitFor(() => expect(realtime.status).toBe('idle'));
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.instances).toHaveLength(1);
  });
});
