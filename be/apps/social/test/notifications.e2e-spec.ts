/**
 * E2E thông báo (notifications): chạy trên social_db thật (đã migrate).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';

import { configureServiceApp, UserRole } from '@app/common';
import {
  CommerceEvents,
  EventEnvelope,
  OrderPaidPayload,
  SellerOrderShipmentPayload,
} from '@app/contracts';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { CommerceNotificationsConsumer } from '../src/notifications/commerce-notifications.consumer';
import { NotificationTypes } from '../src/notifications/notification.entity';
import { SocialModule } from '../src/social.module';
import { ArtworkSummary } from '../src/summaries/artwork-summary.entity';
import { UserSummary } from '../src/summaries/user-summary.entity';

interface NotificationItem {
  id: string;
  type: string;
  targetType: string | null;
  targetId: string | null;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  actor: {
    id: string;
    fullName: string;
    avatarUrl: string | null;
    sellerSlug: string | null;
  } | null;
  readAt: string | null;
  createdAt: string;
}

describe('Notifications (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  let consumer: CommerceNotificationsConsumer;

  const userIds: string[] = [];
  const targetIds: string[] = [];
  const eventIds: string[] = [];

  const http = () => request(app.getHttpServer());

  const makeUser = async (
    fullName: string,
    sellerSlug: string | null = null,
  ) => {
    const id = randomUUID();
    userIds.push(id);
    await ds.getRepository(UserSummary).save({
      userId: id,
      fullName,
      avatarUrl: `https://img.artium.vn/${id}.jpg`,
      sellerSlug,
      updatedAt: new Date(),
    });
    const token = await jwt.signAsync({
      sub: id,
      email: `${id}@artium.test`,
      role: sellerSlug ? UserRole.Seller : UserRole.Collector,
      ev: true,
    });
    return { id, auth: `Bearer ${token}` };
  };

  const makeArtwork = async (sellerId: string, title = 'Phố cổ mùa thu') => {
    const id = randomUUID();
    targetIds.push(id);
    await ds.getRepository(ArtworkSummary).save({
      artworkId: id,
      sellerId,
      title,
      coverImageUrl: null,
      isPublic: true,
      updatedAt: new Date(),
    });
    return id;
  };

  const makeMoment = async (
    userId: string,
    caption = 'Khoảnh khắc sáng tác',
  ) => {
    const [{ id }] = await ds.query<{ id: string }[]>(
      `INSERT INTO moments (user_id, caption, media_url, media_public_id, media_type, thumbnail_url, expires_at)
       VALUES ($1, $2, 'https://x/m.jpg', 'm', 'image', 'https://x/t.jpg', now() + interval '1 hour')
       RETURNING id`,
      [userId, caption],
    );
    targetIds.push(id);
    return id;
  };

  const list = (auth: string) =>
    http()
      .get('/api/notifications?page=1&pageSize=20')
      .set('Authorization', auth);

  const unreadCount = (auth: string) =>
    http().get('/api/notifications/unread-count').set('Authorization', auth);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    consumer = app.get(CommerceNotificationsConsumer);
  });

  afterAll(async () => {
    if (userIds.length) {
      await ds.query(
        `DELETE FROM notifications WHERE user_id = ANY($1) OR actor_id = ANY($1)`,
        [userIds],
      );
      await ds.query(
        `DELETE FROM follows WHERE follower_id = ANY($1) OR followee_id = ANY($1)`,
        [userIds],
      );
      await ds.query(`DELETE FROM reactions WHERE user_id = ANY($1)`, [
        userIds,
      ]);
      await ds.query(`DELETE FROM comments WHERE user_id = ANY($1)`, [userIds]);
      await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
        userIds,
      ]);
    }
    if (targetIds.length) {
      await ds.query(`DELETE FROM reactions WHERE target_id = ANY($1)`, [
        targetIds,
      ]);
      await ds.query(`DELETE FROM comments WHERE target_id = ANY($1)`, [
        targetIds,
      ]);
      await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [
        targetIds,
      ]);
      await ds.query(`DELETE FROM moments WHERE id = ANY($1)`, [targetIds]);
      await ds.query(
        `DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`,
        [targetIds],
      );
    }
    if (eventIds.length) {
      await ds.query(`DELETE FROM inbox WHERE message_id = ANY($1)`, [
        eventIds,
      ]);
    }
    await app.close();
  });

  it('chưa đăng nhập => 401 ở mọi endpoint thông báo', async () => {
    await http().get('/api/notifications').expect(401);
    await http().get('/api/notifications/unread-count').expect(401);
    await http().patch(`/api/notifications/${randomUUID()}/read`).expect(401);
    await http().post('/api/notifications/read-all').expect(401);
  });

  it('like tác phẩm / moment / bình luận: sinh 1 thông báo, chống trùng khi bỏ tym rồi tym lại, bỏ qua tự tym', async () => {
    const owner = await makeUser('Nguyễn Thị Lan', 'nguyen-thi-lan');
    const actor = await makeUser('Lê Hoàng Anh');
    const art = await makeArtwork(owner.id, 'Phố cổ mùa thu');
    const moment = await makeMoment(owner.id, 'Nắng sớm trên xưởng');

    // Tự tym => không sinh thông báo
    await http()
      .put(`/api/reactions/artwork/${art}`)
      .set('Authorization', owner.auth)
      .expect(200);
    expect((await unreadCount(owner.auth).expect(200)).body).toEqual({
      count: 0,
    });

    // Người khác tym tác phẩm => 1 thông báo
    await http()
      .put(`/api/reactions/artwork/${art}`)
      .set('Authorization', actor.auth)
      .expect(200);
    // Bỏ tym rồi tym lại => vẫn chỉ 1 thông báo (unique partial index)
    await http()
      .delete(`/api/reactions/artwork/${art}`)
      .set('Authorization', actor.auth)
      .expect(200);
    await http()
      .put(`/api/reactions/artwork/${art}`)
      .set('Authorization', actor.auth)
      .expect(200);

    // Tym moment => thêm 1 thông báo
    await http()
      .put(`/api/reactions/moment/${moment}`)
      .set('Authorization', actor.auth)
      .expect(200);

    const res = await list(owner.auth).expect(200);
    const items = (res.body as { items: NotificationItem[] }).items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      type: NotificationTypes.ReactionCreated,
      targetType: 'moment',
      targetId: moment,
      title: 'Lê Hoàng Anh đã thích moment của bạn',
      body: 'Nắng sớm trên xưởng',
      data: { momentId: moment },
    });
    expect(items[1]).toMatchObject({
      type: NotificationTypes.ReactionCreated,
      targetType: 'artwork',
      targetId: art,
      title: 'Lê Hoàng Anh đã thích tác phẩm của bạn',
      body: 'Phố cổ mùa thu',
      data: { artworkId: art },
      actor: { id: actor.id, fullName: 'Lê Hoàng Anh' },
    });
  });

  it('bình luận và trả lời bình luận: sinh đúng loại, bỏ qua tự bình luận / tự trả lời', async () => {
    const owner = await makeUser('Nghệ sĩ A', 'nghe-si-a');
    const commenter = await makeUser('Minh B');
    const replier = await makeUser('Hoa C');
    const art = await makeArtwork(owner.id, 'Hoàng hôn');

    // Chủ tác phẩm tự bình luận => không báo
    const ownComment = (
      await http()
        .post('/api/comments')
        .set('Authorization', owner.auth)
        .send({
          targetType: 'artwork',
          targetId: art,
          content: 'Ghi chú tác giả',
        })
        .expect(201)
    ).body as { id: string };
    targetIds.push(ownComment.id);
    expect((await unreadCount(owner.auth).expect(200)).body).toEqual({
      count: 0,
    });

    // Người khác bình luận => báo chủ tác phẩm (social.comment.created)
    const rootComment = (
      await http()
        .post('/api/comments')
        .set('Authorization', commenter.auth)
        .send({
          targetType: 'artwork',
          targetId: art,
          content: 'Tranh rất có chiều sâu',
        })
        .expect(201)
    ).body as { id: string };
    targetIds.push(rootComment.id);

    // Người đó tự trả lời bình luận của mình => không báo
    const selfReply = (
      await http()
        .post('/api/comments')
        .set('Authorization', commenter.auth)
        .send({
          targetType: 'artwork',
          targetId: art,
          parentId: rootComment.id,
          content: 'Bổ sung thêm ý',
        })
        .expect(201)
    ).body as { id: string };
    targetIds.push(selfReply.id);
    expect((await unreadCount(commenter.auth).expect(200)).body).toEqual({
      count: 0,
    });

    // Hoa C trả lời bình luận của Minh B => báo Minh B (social.comment.replied)
    const reply = (
      await http()
        .post('/api/comments')
        .set('Authorization', replier.auth)
        .send({
          targetType: 'artwork',
          targetId: art,
          parentId: rootComment.id,
          content: 'Đồng ý với bạn!',
        })
        .expect(201)
    ).body as { id: string };
    targetIds.push(reply.id);

    const ownerNotifs = (await list(owner.auth).expect(200)).body as {
      items: NotificationItem[];
    };
    expect(ownerNotifs.items).toHaveLength(1);
    expect(ownerNotifs.items[0]).toMatchObject({
      type: NotificationTypes.CommentCreated,
      title: 'Minh B đã bình luận tác phẩm "Hoàng hôn"',
      body: 'Tranh rất có chiều sâu',
      data: { artworkId: art, commentId: rootComment.id },
    });

    const commenterNotifs = (await list(commenter.auth).expect(200)).body as {
      items: NotificationItem[];
    };
    expect(commenterNotifs.items).toHaveLength(1);
    expect(commenterNotifs.items[0]).toMatchObject({
      type: NotificationTypes.CommentReplied,
      targetType: 'comment',
      targetId: rootComment.id,
      title: 'Hoa C đã trả lời bình luận của bạn',
      body: 'Đồng ý với bạn!',
      data: { artworkId: art, commentId: reply.id, parentId: rootComment.id },
    });
  });

  it('theo dõi: tạo 1 thông báo, bỏ theo dõi rồi theo dõi lại không trùng; đọc 1 và đọc tất cả cập nhật badge', async () => {
    const artist = await makeUser('Trần Đức Minh', 'tran-duc-minh');
    const fan = await makeUser('Khán giả D', 'khan-gia-d');

    await http()
      .post(`/api/follows/${artist.id}`)
      .set('Authorization', fan.auth)
      .expect(200);
    await http()
      .delete(`/api/follows/${artist.id}`)
      .set('Authorization', fan.auth)
      .expect(200);
    await http()
      .post(`/api/follows/${artist.id}`)
      .set('Authorization', fan.auth)
      .expect(200);

    const items = (
      (await list(artist.auth).expect(200)).body as {
        items: NotificationItem[];
      }
    ).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: NotificationTypes.Followed,
      targetType: 'user',
      targetId: artist.id,
      title: 'Khán giả D đã bắt đầu theo dõi bạn',
      actor: { id: fan.id, sellerSlug: 'khan-gia-d' },
    });

    // Không thể đọc thông báo của người khác => 404
    await http()
      .patch(`/api/notifications/${items[0].id}/read`)
      .set('Authorization', fan.auth)
      .expect(404);

    // Đọc 1 thông báo => unreadCount giảm xuống 0
    const readRes = await http()
      .patch(`/api/notifications/${items[0].id}/read`)
      .set('Authorization', artist.auth)
      .expect(200);
    expect(readRes.body).toMatchObject({ id: items[0].id, unreadCount: 0 });
    expect((await unreadCount(artist.auth).expect(200)).body).toEqual({
      count: 0,
    });
  });

  it('commerce events: order.paid (cho người bán) & seller_order.shipped (cho người mua), idempotent qua inbox, read-all đưa về 0', async () => {
    const seller = await makeUser('Hanoi Art Space', 'hanoi-art-space');
    const buyer = await makeUser('Người mua E');
    const art = await makeArtwork(seller.id, 'Sóng biển');
    const orderId = randomUUID();
    const sellerOrderId = randomUUID();

    const paidEventId = randomUUID();
    eventIds.push(paidEventId);
    const paidEnvelope: EventEnvelope<OrderPaidPayload> = {
      id: paidEventId,
      type: CommerceEvents.OrderPaid,
      source: 'commerce',
      occurredAt: new Date().toISOString(),
      payload: {
        orderId,
        orderNumber: 'ART-20261208-000001',
        buyerId: buyer.id,
        totalAmount: 15_000_000,
        paidAt: new Date().toISOString(),
        items: [
          {
            artworkId: art,
            sellerId: seller.id,
            quantity: 1,
            unitPrice: 15_000_000,
          },
        ],
        sellerIds: [seller.id],
      },
    };
    expect(await consumer.handle(paidEnvelope)).toBe(true);
    // Nhận trùng event => inbox chặn, không tạo thêm thông báo
    expect(await consumer.handle(paidEnvelope)).toBe(false);

    const shippedEventId = randomUUID();
    eventIds.push(shippedEventId);
    const shippedEnvelope: EventEnvelope<SellerOrderShipmentPayload> = {
      id: shippedEventId,
      type: CommerceEvents.SellerOrderShipped,
      source: 'commerce',
      occurredAt: new Date().toISOString(),
      payload: {
        sellerOrderId,
        orderId,
        orderNumber: 'ART-20261208-000001',
        buyerId: buyer.id,
        sellerId: seller.id,
        carrier: 'Viettel Post',
        trackingNumber: 'VTP999888',
      },
    };
    expect(await consumer.handle(shippedEnvelope)).toBe(true);
    expect(await consumer.handle(shippedEnvelope)).toBe(false);

    const sellerItems = (
      (await list(seller.auth).expect(200)).body as {
        items: NotificationItem[];
      }
    ).items;
    expect(sellerItems).toHaveLength(1);
    expect(sellerItems[0]).toMatchObject({
      type: NotificationTypes.OrderPaid,
      title: 'Người mua E đã thanh toán đơn hàng #ART-20261208-000001',
      body: 'Sóng biển',
      data: {
        orderId,
        orderNumber: 'ART-20261208-000001',
        artworkId: art,
      },
    });

    const buyerItems = (
      (await list(buyer.auth).expect(200)).body as {
        items: NotificationItem[];
      }
    ).items;
    expect(buyerItems).toHaveLength(2);
    expect(buyerItems).toContainEqual(
      expect.objectContaining({
        type: NotificationTypes.BuyerOrderConfirmed,
        title:
          'Thanh toán thành công, đơn hàng #ART-20261208-000001 đã được xác nhận',
        body: 'Nghệ sĩ sẽ chuẩn bị gửi tác phẩm cho bạn.',
        data: {
          orderId,
          orderNumber: 'ART-20261208-000001',
        },
      }),
    );
    expect(buyerItems).toContainEqual(
      expect.objectContaining({
        type: NotificationTypes.SellerOrderShipped,
        title: 'Hanoi Art Space đã gửi đơn hàng #ART-20261208-000001',
        body: 'Viettel Post · VTP999888',
        data: {
          orderId,
          sellerOrderId,
          orderNumber: 'ART-20261208-000001',
        },
      }),
    );

    // Thêm 1 thông báo nữa cho seller để kiểm tra read-all
    const buyer2 = await makeUser('Khách F');
    await http()
      .post(`/api/follows/${seller.id}`)
      .set('Authorization', buyer2.auth)
      .expect(200);
    expect((await unreadCount(seller.auth).expect(200)).body).toEqual({
      count: 2,
    });
    const readAllRes = await http()
      .post('/api/notifications/read-all')
      .set('Authorization', seller.auth)
      .expect(200);
    expect(readAllRes.body).toEqual({ updatedCount: 2, unreadCount: 0 });
    expect((await unreadCount(seller.auth).expect(200)).body).toEqual({
      count: 0,
    });
  });
});
