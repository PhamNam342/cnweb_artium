/** E2E hội thoại: chạy trên social_db đã migrate bằng `npm run test:e2e`. */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';

import { configureServiceApp, UserRole } from '@app/common';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SocialModule } from '../src/social.module';
import { ArtworkSummary } from '../src/summaries/artwork-summary.entity';
import { UserSummary } from '../src/summaries/user-summary.entity';

interface TestUser {
  id: string;
  auth: string;
}

interface ApiMessage {
  id: string;
  conversationId: string;
  sender: { id: string; displayName: string; avatarUrl: string | null };
  type: string;
  content: string | null;
  artwork?: {
    id: string;
    title: string;
    imageUrl: string;
    price: number | null;
  };
  replyTo?: { id: string; content: string | null; senderName: string };
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
}

interface ApiConversation {
  id: string;
  otherParticipant: { id: string; displayName: string };
}

function bodyOf<T>(response: { body: unknown }): T {
  return response.body as T;
}

describe('Conversations (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const userIds: string[] = [];
  const artworkIds: string[] = [];
  const conversationIds: string[] = [];
  const http = () => request(app.getHttpServer());

  const makeUser = async (name: string, seller = false): Promise<TestUser> => {
    const id = randomUUID();
    userIds.push(id);
    await ds.getRepository(UserSummary).save({
      userId: id,
      fullName: name,
      avatarUrl: null,
      sellerSlug: seller ? `artist-${id.slice(0, 8)}` : null,
      updatedAt: new Date(),
    });
    const token = await jwt.signAsync({
      sub: id,
      email: `${id}@artium.test`,
      role: seller ? UserRole.Seller : UserRole.Collector,
      ev: true,
    });
    return { id, auth: `Bearer ${token}` };
  };

  const makeArtwork = async (sellerId: string) => {
    const artworkId = randomUUID();
    artworkIds.push(artworkId);
    await ds.getRepository(ArtworkSummary).save({
      artworkId,
      sellerId,
      title: 'Tranh mùa thu',
      coverImageUrl: 'https://img.artium.test/autumn.jpg',
      price: 1_250_000,
      isPublic: true,
      updatedAt: new Date(),
    });
    return artworkId;
  };

  const open = (user: TestUser, otherUserId: string) =>
    http()
      .post('/api/conversations')
      .set('Authorization', user.auth)
      .send({ userId: otherUserId });

  const sendText = (
    user: TestUser,
    conversationId: string,
    content: string,
    replyToId?: string,
  ) =>
    http()
      .post(`/api/conversations/${conversationId}/messages`)
      .set('Authorization', user.auth)
      .send({ type: 'text', content, ...(replyToId ? { replyToId } : {}) });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    if (!app) return;
    if (conversationIds.length) {
      await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [
        conversationIds,
      ]);
      await ds.query(`DELETE FROM conversations WHERE id = ANY($1)`, [
        conversationIds,
      ]);
    }
    if (userIds.length) {
      await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
        userIds,
      ]);
    }
    if (artworkIds.length) {
      await ds.query(
        `DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`,
        [artworkIds],
      );
    }
    await app.close();
  });

  it('mở direct chat an toàn kể cả khi hai bên tạo cùng lúc', async () => {
    const a = await makeUser('Người dùng A');
    const b = await makeUser('Nghệ sĩ B', true);
    const [firstResponse, secondResponse] = await Promise.all([
      open(a, b.id),
      open(b, a.id),
    ]);
    expect([firstResponse.status, secondResponse.status].sort()).toEqual([
      200, 201,
    ]);
    const first = bodyOf<ApiConversation>(firstResponse);
    const second = bodyOf<ApiConversation>(secondResponse);
    expect(first.id).toBe(second.id);
    expect(first.otherParticipant).toMatchObject({
      id: b.id,
      displayName: 'Nghệ sĩ B',
    });
    conversationIds.push(first.id);

    const count = await ds.query<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count FROM conversations WHERE direct_key = $1`,
      [[a.id, b.id].sort().join(':')],
    );
    expect(count[0].count).toBe(1);
    // CRM: chỉ khi người dùng chủ động nhắn nghệ sĩ (A tạo hội thoại) mới phát social.inquiry.started
    const inquiry = await ds.query<{ payload: Record<string, string> }[]>(
      `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = 'social.inquiry.started'`,
      [first.id],
    );
    expect(inquiry).toHaveLength(firstResponse.status === 201 ? 1 : 0);
    if (inquiry.length) {
      expect(inquiry[0].payload).toMatchObject({
        sellerId: b.id,
        userId: a.id,
      });
    }
    await open(a, a.id).expect(400);
    await open(a, randomUUID()).expect(404);
    await http().post('/api/conversations').send({ userId: b.id }).expect(401);
  });

  it('chặn người ngoài bằng 404 và chỉ thành viên đọc được hội thoại/tin nhắn', async () => {
    const a = await makeUser('Người gửi');
    const b = await makeUser('Người nhận');
    const stranger = await makeUser('Người ngoài');
    const conversation = bodyOf<ApiConversation>(
      await open(a, b.id).expect(201),
    );
    const id = conversation.id;
    conversationIds.push(id);
    const message = (await sendText(a, id, 'Xin chào').expect(201))
      .body as ApiMessage;

    await http()
      .get(`/api/conversations/${id}`)
      .set('Authorization', stranger.auth)
      .expect(404);
    await http()
      .get(`/api/conversations/${id}/messages`)
      .set('Authorization', stranger.auth)
      .expect(404);
    await sendText(stranger, id, 'Không được gửi').expect(404);
    await http()
      .patch(`/api/conversations/${id}/messages/${message.id}`)
      .set('Authorization', stranger.auth)
      .send({ content: 'Sửa' })
      .expect(404);
    await http()
      .delete(`/api/conversations/${id}/messages/${message.id}`)
      .set('Authorization', stranger.auth)
      .expect(404);
  });

  it('giới hạn người gửi ở 20 tin trong 10 giây', async () => {
    const a = await makeUser('Người gửi nhanh');
    const b = await makeUser('Người nhận nhanh');
    const conversation = bodyOf<ApiConversation>(
      await open(a, b.id).expect(201),
    );
    conversationIds.push(conversation.id);

    const statuses: number[] = [];
    for (let index = 0; index < 21; index += 1) {
      const response = await sendText(a, conversation.id, `Tin ${index + 1}`);
      statuses.push(response.status);
    }
    expect(statuses.filter((status) => status === 201)).toHaveLength(20);
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
  });

  it('phân trang before/after liên tục, trả lời cùng chat, sửa và thu hồi tin', async () => {
    const a = await makeUser('Người A');
    const b = await makeUser('Người B');
    const c = await makeUser('Người C');
    const firstConversation = bodyOf<ApiConversation>(
      await open(a, b.id).expect(201),
    );
    const id = firstConversation.id;
    conversationIds.push(id);
    const first = (await sendText(a, id, 'Tin đầu').expect(201))
      .body as ApiMessage;
    const reply = (await sendText(b, id, 'Trả lời', first.id).expect(201))
      .body as ApiMessage;
    expect(reply.replyTo).toMatchObject({ id: first.id, content: 'Tin đầu' });
    const third = (await sendText(a, id, 'Tin cuối').expect(201))
      .body as ApiMessage;
    const secondConversation = bodyOf<ApiConversation>(
      await open(a, c.id).expect(201),
    );
    conversationIds.push(secondConversation.id);
    await sendText(a, secondConversation.id, 'Chat khác').expect(201);

    const before = await http()
      .get(`/api/conversations/${id}/messages?before=${third.id}&limit=2`)
      .set('Authorization', a.auth)
      .expect(200);
    expect(
      bodyOf<{ items: ApiMessage[] }>(before).items.map((item) => item.id),
    ).toEqual([first.id, reply.id]);
    const after = await http()
      .get(`/api/conversations/${id}/messages?after=${first.id}&limit=2`)
      .set('Authorization', a.auth)
      .expect(200);
    expect(
      bodyOf<{ items: ApiMessage[] }>(after).items.map((item) => item.id),
    ).toEqual([reply.id, third.id]);
    await http()
      .get(`/api/conversations/${id}/messages?before=${randomUUID()}`)
      .set('Authorization', a.auth)
      .expect(404);
    await http()
      .get(`/api/conversations/${id}/messages?before=${first.id}`)
      .set('Authorization', a.auth)
      .expect(200);

    const updated = await http()
      .patch(`/api/conversations/${id}/messages/${first.id}`)
      .set('Authorization', a.auth)
      .send({ content: 'Tin đã sửa' })
      .expect(200);
    expect(updated.body).toMatchObject({ id: first.id, content: 'Tin đã sửa' });
    await http()
      .patch(`/api/conversations/${id}/messages/${reply.id}`)
      .set('Authorization', a.auth)
      .send({ content: 'Sửa tin của người khác' })
      .expect(404);
    await ds.query('UPDATE messages SET created_at = $2 WHERE id = $1', [
      third.id,
      new Date(Date.now() - 16 * 60 * 1000),
    ]);
    await http()
      .patch(`/api/conversations/${id}/messages/${third.id}`)
      .set('Authorization', a.auth)
      .send({ content: 'Tin đã quá 15 phút' })
      .expect(400);

    const deleted = await http()
      .delete(`/api/conversations/${id}/messages/${first.id}`)
      .set('Authorization', a.auth)
      .expect(200);
    expect(deleted.body).toMatchObject({
      id: first.id,
      content: null,
      deleted: true,
    });
    await http()
      .delete(`/api/conversations/${id}/messages/${reply.id}`)
      .set('Authorization', a.auth)
      .expect(404);
  });

  it('đếm hội thoại chưa đọc, không cho last_read lùi, tắt/bật thông báo', async () => {
    const a = await makeUser('Người đọc');
    const b = await makeUser('Người gửi tin');
    const conversation = bodyOf<ApiConversation>(
      await open(a, b.id).expect(201),
    );
    const id = conversation.id;
    conversationIds.push(id);
    const first = (await sendText(b, id, 'Một').expect(201)).body as ApiMessage;
    const second = (await sendText(b, id, 'Hai').expect(201))
      .body as ApiMessage;

    const unreadResponse = await http()
      .get('/api/conversations/unread-count')
      .set('Authorization', a.auth)
      .expect(200);
    expect(bodyOf<{ count: number }>(unreadResponse).count).toBe(1);
    const readResponse = await http()
      .post(`/api/conversations/${id}/read`)
      .set('Authorization', a.auth)
      .send({ messageId: second.id })
      .expect(200);
    expect(bodyOf<{ unreadCount: number }>(readResponse).unreadCount).toBe(0);
    await http()
      .post(`/api/conversations/${id}/read`)
      .set('Authorization', a.auth)
      .send({ messageId: first.id })
      .expect(200);
    const unreadMessage = (
      await sendText(b, id, 'Tin mới chưa đọc').expect(201)
    ).body as ApiMessage;
    const unreadAfterSend = await http()
      .get('/api/conversations/unread-count')
      .set('Authorization', a.auth)
      .expect(200);
    expect(bodyOf<{ count: number }>(unreadAfterSend).count).toBe(1);
    await http()
      .delete(`/api/conversations/${id}/messages/${unreadMessage.id}`)
      .set('Authorization', b.auth)
      .expect(200);
    const unreadAfterDelete = await http()
      .get('/api/conversations/unread-count')
      .set('Authorization', a.auth)
      .expect(200);
    expect(bodyOf<{ count: number }>(unreadAfterDelete).count).toBe(0);
    const messagesResponse = await http()
      .get(`/api/conversations/${id}/messages`)
      .set('Authorization', a.auth)
      .expect(200);
    expect(
      bodyOf<{ items: ApiMessage[] }>(messagesResponse).items,
    ).toHaveLength(3);
    const until = new Date(Date.now() + 60_000).toISOString();
    const muteResponse = await http()
      .patch(`/api/conversations/${id}/mute`)
      .set('Authorization', a.auth)
      .send({ until })
      .expect(200);
    expect(bodyOf<{ mutedUntil: string }>(muteResponse)).toMatchObject({
      mutedUntil: until,
    });
    const unmuteResponse = await http()
      .patch(`/api/conversations/${id}/mute`)
      .set('Authorization', a.auth)
      .send({ until: null })
      .expect(200);
    expect(
      bodyOf<{ mutedUntil: string | null }>(unmuteResponse).mutedUntil,
    ).toBeNull();
    await http()
      .post(`/api/conversations/${id}/read`)
      .set('Authorization', a.auth)
      .send({ messageId: randomUUID() })
      .expect(404);
  });

  it('chia sẻ tác phẩm có tên, ảnh và giá; từ chối tác phẩm không công khai', async () => {
    const buyer = await makeUser('Người mua');
    const seller = await makeUser('Nghệ sĩ', true);
    const artworkId = await makeArtwork(seller.id);
    const privateArtworkId = await makeArtwork(seller.id);
    await ds
      .getRepository(ArtworkSummary)
      .update({ artworkId: privateArtworkId }, { isPublic: false });
    const conversation = bodyOf<ApiConversation>(
      await open(buyer, seller.id).expect(201),
    );
    const id = conversation.id;
    conversationIds.push(id);

    const shared = await http()
      .post(`/api/conversations/${id}/messages`)
      .set('Authorization', buyer.auth)
      .send({ type: 'artwork_share', artworkId })
      .expect(201);
    expect(shared.body).toMatchObject({
      type: 'artwork_share',
      content: null,
      artwork: {
        id: artworkId,
        title: 'Tranh mùa thu',
        imageUrl: 'https://img.artium.test/autumn.jpg',
        price: 1_250_000,
      },
    });
    await http()
      .post(`/api/conversations/${id}/messages`)
      .set('Authorization', buyer.auth)
      .send({ type: 'artwork_share', artworkId: privateArtworkId })
      .expect(404);
    await http()
      .post(`/api/conversations/${id}/messages`)
      .set('Authorization', buyer.auth)
      .send({ type: 'text', content: '  ' })
      .expect(400);
  });
});
