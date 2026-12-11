/**
 * E2E tin nhắn thời gian thực (WebSocket /api/realtime) trên social_db thật.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';

import { configureServiceApp, UserRole } from '@app/common';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { WebSocket } from 'ws';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';
import { SocialModule } from '../src/social.module';
import { UserSummary } from '../src/summaries/user-summary.entity';

interface U {
  id: string;
  token: string;
}
type Event = Record<string, unknown> & { type: string };

/** Client WebSocket ghi lại mọi sự kiện nhận được để chờ / kiểm tra. */
class Probe {
  readonly events: Event[] = [];
  closeCode: number | null = null;
  constructor(readonly ws: WebSocket) {
    ws.on('message', (d: Buffer) =>
      this.events.push(JSON.parse(d.toString('utf8')) as Event),
    );
    ws.on('close', (code) => (this.closeCode = code));
  }
  send(obj: object) {
    this.ws.send(JSON.stringify(obj));
  }
  async waitFor(pred: (e: Event) => boolean, ms = 3000): Promise<Event> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = this.events.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(
      `Không nhận được sự kiện. Đã nhận: ${JSON.stringify(this.events)}`,
    );
  }
  async waitClose(ms = 3000): Promise<number> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (this.closeCode !== null) return this.closeCode;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('Kết nối không đóng');
  }
}

describe('Realtime (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let gateway: RealtimeGateway;
  let url: string;
  const userIds: string[] = [];
  const conversationIds: string[] = [];
  const probes: Probe[] = [];
  const http = () => request(app.getHttpServer());

  const makeUser = async (name: string): Promise<U> => {
    const id = randomUUID();
    userIds.push(id);
    await ds.getRepository(UserSummary).save({
      userId: id,
      fullName: name,
      avatarUrl: null,
      sellerSlug: null,
      updatedAt: new Date(),
    });
    const token = await jwt.signAsync({
      sub: id,
      email: `${id}@artium.test`,
      role: UserRole.Collector,
      ev: true,
    });
    return { id, token };
  };

  const connect = async (u?: U): Promise<Probe> => {
    const ws = new WebSocket(url);
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    const p = new Probe(ws);
    probes.push(p);
    if (u) {
      p.send({ type: 'auth', token: u.token });
      await p.waitFor((e) => e.type === 'ready');
    }
    return p;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.listen(0);
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    gateway = app.get(RealtimeGateway);
    const server = app.getHttpServer() as unknown as Server;
    const port = (server.address() as AddressInfo).port;
    url = `ws://127.0.0.1:${port}/api/realtime`;
  });

  afterAll(async () => {
    for (const p of probes) p.ws.terminate();
    if (conversationIds.length)
      await ds.query(`DELETE FROM conversations WHERE id = ANY($1)`, [
        conversationIds,
      ]);
    if (userIds.length) {
      await ds.query(`DELETE FROM notifications WHERE user_id = ANY($1)`, [
        userIds,
      ]);
      await ds.query(
        `DELETE FROM outbox WHERE payload->>'senderId' = ANY($1)`,
        [userIds],
      );
      await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
        userIds,
      ]);
    }
    await app.close();
  });

  it('token sai => đóng 4401; đường dẫn khác không nâng cấp', async () => {
    const p = await connect();
    p.send({ type: 'auth', token: 'khong-hop-le' });
    expect(await p.waitClose()).toBe(4401);

    const other = new WebSocket(url.replace('/api/realtime', '/api/khac'));
    await new Promise<void>((res) => {
      other.once('error', () => res());
      other.once('close', () => res());
    });
    expect(other.readyState).not.toBe(WebSocket.OPEN);
  });

  it('gửi tin => người nhận (mọi tab) và người gửi nhận sự kiện sau commit; người ngoài không nhận', async () => {
    const a = await makeUser('An');
    const b = await makeUser('Bình');
    const outsider = await makeUser('Người ngoài');
    const conv = (
      await http()
        .post('/api/conversations')
        .set('Authorization', `Bearer ${a.token}`)
        .send({ userId: b.id })
        .expect(201)
    ).body as { id: string };
    conversationIds.push(conv.id);

    const pa = await connect(a);
    const pb1 = await connect(b);
    const pb2 = await connect(b);
    const px = await connect(outsider);
    expect(gateway.connectionCount(b.id)).toBe(2);

    const sent = (
      await http()
        .post(`/api/conversations/${conv.id}/messages`)
        .set('Authorization', `Bearer ${a.token}`)
        .send({ type: 'text', content: 'Chào bạn' })
        .expect(201)
    ).body as { id: string };

    const ev = {
      type: 'message.created',
      conversationId: conv.id,
      messageId: sent.id,
      senderId: a.id,
    };
    expect(await pb1.waitFor((e) => e.type === 'message.created')).toEqual(ev);
    expect(await pb2.waitFor((e) => e.type === 'message.created')).toEqual(ev);
    expect(await pa.waitFor((e) => e.type === 'message.created')).toEqual(ev);
    // Tin nhắn tạo thông báo cho B => chuông cập nhật.
    await pb1.waitFor((e) => e.type === 'notification.created');

    // Sửa / xóa / đã đọc.
    await http()
      .patch(`/api/conversations/${conv.id}/messages/${sent.id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ content: 'Chào bạn!' })
      .expect(200);
    await pb1.waitFor(
      (e) => e.type === 'message.updated' && e.messageId === sent.id,
    );
    await http()
      .post(`/api/conversations/${conv.id}/read`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ messageId: sent.id });
    await pa.waitFor(
      (e) => e.type === 'conversation.read' && e.userId === b.id,
    );
    await http()
      .delete(`/api/conversations/${conv.id}/messages/${sent.id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .expect(200);
    await pb2.waitFor((e) => e.type === 'message.deleted');

    // Đang gõ: chỉ tới người kia; người ngoài gửi typing vào cuộc trò chuyện không phải của mình thì bị bỏ qua.
    pa.send({ type: 'typing', conversationId: conv.id });
    expect(await pb1.waitFor((e) => e.type === 'typing')).toEqual({
      type: 'typing',
      conversationId: conv.id,
      userId: a.id,
    });
    px.send({ type: 'typing', conversationId: conv.id });
    await new Promise((r) => setTimeout(r, 300));
    expect(pa.events.filter((e) => e.type === 'typing')).toHaveLength(0);
    expect(px.events.filter((e) => e.type !== 'ready')).toHaveLength(0);
  });

  it('tin nhắn lỗi (rollback) không phát sự kiện', async () => {
    const a = await makeUser('C');
    const b = await makeUser('D');
    const conv = (
      await http()
        .post('/api/conversations')
        .set('Authorization', `Bearer ${a.token}`)
        .send({ userId: b.id })
        .expect(201)
    ).body as { id: string };
    conversationIds.push(conv.id);
    const pb = await connect(b);
    await http()
      .post(`/api/conversations/${conv.id}/messages`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ type: 'text', content: 'trả lời', replyToId: randomUUID() })
      .expect(404);
    await new Promise((r) => setTimeout(r, 300));
    expect(pb.events.filter((e) => e.type === 'message.created')).toHaveLength(
      0,
    );
  });

  it('token hết hạn => server đóng 4401 đúng lúc', async () => {
    const a = await makeUser('E');
    const short = await jwt.signAsync(
      { sub: a.id, email: 'e@t.test', role: UserRole.Collector, ev: true },
      { expiresIn: 1 },
    );
    const p = await connect();
    p.send({ type: 'auth', token: short });
    await p.waitFor((e) => e.type === 'ready');
    expect(await p.waitClose(3000)).toBe(4401);
    expect(gateway.connectionCount(a.id)).toBe(0);
  });
});
