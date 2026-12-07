/**
 * E2E bình luận (issue 02): chạy trên social_db thật (SOCIAL_DATABASE_URL trong be/.env, đã migrate).
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';

import { configureServiceApp, UserRole } from '@app/common';
import { SocialEvents } from '@app/contracts';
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

interface CommentBody {
  id: string;
  content: string | null;
  parentId: string | null;
  replyCount: number;
  likeCount: number;
  likedByMe: boolean;
  editedAt: string | null;
  deleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
  author: { fullName: string };
}
interface PageBody {
  items: CommentBody[];
  total: number;
  page: number;
}

describe('Comments (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const userIds: string[] = [];
  const artworkIds: string[] = [];

  const newUser = async (fullName = 'Người dùng thử') => {
    const id = randomUUID();
    userIds.push(id);
    await ds.getRepository(UserSummary).save({
      userId: id,
      fullName,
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
    return { id, auth: `Bearer ${token}` };
  };
  const newArtwork = async (sellerId: string, isPublic = true) => {
    const id = randomUUID();
    artworkIds.push(id);
    await ds.getRepository(ArtworkSummary).save({
      artworkId: id,
      sellerId,
      title: 'Tác phẩm thử',
      coverImageUrl: null,
      isPublic,
      updatedAt: new Date(),
    });
    return id;
  };

  const http = () => request(app.getHttpServer());
  const post = (
    auth: string,
    artworkId: string,
    content: string,
    parentId?: string,
  ) =>
    http()
      .post('/api/comments')
      .set('Authorization', auth)
      .send({ targetType: 'artwork', targetId: artworkId, content, parentId });
  const list = (artworkId: string, auth?: string, query = '') => {
    const r = http().get(
      `/api/comments?targetType=artwork&targetId=${artworkId}${query}`,
    );
    return auth ? r.set('Authorization', auth) : r;
  };
  const events = async (artworkId: string) =>
    ds.query<{ payload: { count: number; targetOwnerId: string } }[]>(
      `SELECT payload FROM outbox WHERE aggregate_id = $1 AND event_type = $2 ORDER BY created_at, id`,
      [artworkId, SocialEvents.CommentChanged],
    );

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
    if (artworkIds.length) {
      await ds.query(`DELETE FROM comments WHERE target_id = ANY($1)`, [
        artworkIds,
      ]);
      await ds.query(`DELETE FROM outbox WHERE aggregate_id = ANY($1)`, [
        artworkIds,
      ]);
      await ds.query(
        `DELETE FROM artwork_summaries WHERE artwork_id = ANY($1)`,
        [artworkIds],
      );
    }
    if (userIds.length)
      await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
        userIds,
      ]);
    await app.close();
  });

  it('chưa đăng nhập: POST 401, GET công khai 200', async () => {
    const owner = await newUser();
    const art = await newArtwork(owner.id);
    await http()
      .post('/api/comments')
      .send({ targetType: 'artwork', targetId: art, content: 'hi' })
      .expect(401);
    await list(art).expect(200);
  });

  it('nội dung: rỗng / toàn khoảng trắng / 1001 ký tự => 400; <script> giữ nguyên văn', async () => {
    const owner = await newUser();
    const a = await newUser();
    const art = await newArtwork(owner.id);
    await post(a.auth, art, '').expect(400);
    await post(a.auth, art, '   \n  ').expect(400);
    await post(a.auth, art, 'x'.repeat(1001)).expect(400);
    await post(a.auth, art, 'x'.repeat(1000)).expect(201);

    const raw = '  <script>alert(1)</script>\n<b>đậm</b>  ';
    const res = await post(a.auth, art, raw).expect(201);
    expect((res.body as CommentBody).content).toBe(raw.trim());
    const got = (await list(art).expect(200)).body as PageBody;
    expect(got.items.map((c) => c.content)).toContain(raw.trim());
  });

  it('targetType chỉ nhận artwork / moment (không bình luận vào bình luận)', async () => {
    const owner = await newUser();
    const a = await newUser();
    const art = await newArtwork(owner.id);
    await http()
      .post('/api/comments')
      .set('Authorization', a.auth)
      .send({ targetType: 'comment', targetId: art, content: 'x' })
      .expect(400);
  });

  it('tác phẩm nháp: đọc và viết đều 404, nhưng xóa vẫn được', async () => {
    const owner = await newUser();
    const a = await newUser();
    const art = await newArtwork(owner.id);
    const c = (await post(a.auth, art, 'trước khi gỡ').expect(201))
      .body as CommentBody;
    await ds.query(
      `UPDATE artwork_summaries SET is_public = false WHERE artwork_id = $1`,
      [art],
    );
    await post(a.auth, art, 'sau khi gỡ').expect(404);
    await list(art).expect(404);
    await http()
      .patch(`/api/comments/${c.id}`)
      .set('Authorization', a.auth)
      .send({ content: 'sửa' })
      .expect(404);
    await http()
      .delete(`/api/comments/${c.id}`)
      .set('Authorization', a.auth)
      .expect(204);
  });

  it('trả lời 1 cấp: trả lời một câu trả lời => parentId là câu gốc, replyCount = 2', async () => {
    const owner = await newUser();
    const a = await newUser();
    const b = await newUser();
    const art = await newArtwork(owner.id);
    const root = (await post(a.auth, art, 'gốc').expect(201))
      .body as CommentBody;
    const r1 = (await post(b.auth, art, 'r1', root.id).expect(201))
      .body as CommentBody;
    expect(r1.parentId).toBe(root.id);
    const r2 = (await post(a.auth, art, 'r2', r1.id).expect(201))
      .body as CommentBody;
    expect(r2.parentId).toBe(root.id);

    const got = (await list(art).expect(200)).body as PageBody;
    expect(got.items).toHaveLength(1);
    expect(got.items[0].replyCount).toBe(2);
    const replies = (
      await http().get(`/api/comments/${root.id}/replies`).expect(200)
    ).body as PageBody;
    expect(replies.items.map((c) => c.content)).toEqual(['r1', 'r2']);
  });

  it('parentId thuộc tác phẩm khác => 400', async () => {
    const owner = await newUser();
    const a = await newUser();
    const art1 = await newArtwork(owner.id);
    const art2 = await newArtwork(owner.id);
    const root = (await post(a.auth, art1, 'gốc').expect(201))
      .body as CommentBody;
    await post(a.auth, art2, 'sai chỗ', root.id).expect(400);
  });

  it('sửa / xóa: người ngoài 403; tác giả sửa có editedAt; chủ tác phẩm xóa được', async () => {
    const owner = await newUser();
    const a = await newUser();
    const stranger = await newUser();
    const art = await newArtwork(owner.id);
    const c = (await post(a.auth, art, 'của A').expect(201))
      .body as CommentBody;

    await http()
      .patch(`/api/comments/${c.id}`)
      .set('Authorization', stranger.auth)
      .send({ content: 'hack' })
      .expect(403);
    await http()
      .delete(`/api/comments/${c.id}`)
      .set('Authorization', stranger.auth)
      .expect(403);
    // chủ tác phẩm không sửa được bình luận của người khác
    await http()
      .patch(`/api/comments/${c.id}`)
      .set('Authorization', owner.auth)
      .send({ content: 'hack' })
      .expect(403);

    const edited = (
      await http()
        .patch(`/api/comments/${c.id}`)
        .set('Authorization', a.auth)
        .send({ content: '  đã sửa  ' })
        .expect(200)
    ).body as CommentBody;
    expect(edited.content).toBe('đã sửa');
    expect(edited.editedAt).not.toBeNull();

    // quyền theo người xem
    const asA = ((await list(art, a.auth)).body as PageBody).items[0];
    expect(asA).toMatchObject({ canEdit: true, canDelete: true });
    const asOwner = ((await list(art, owner.auth)).body as PageBody).items[0];
    expect(asOwner).toMatchObject({ canEdit: false, canDelete: true });
    const asStranger = ((await list(art, stranger.auth)).body as PageBody)
      .items[0];
    expect(asStranger).toMatchObject({ canEdit: false, canDelete: false });

    await http()
      .delete(`/api/comments/${c.id}`)
      .set('Authorization', owner.auth)
      .expect(204);
    // đã xóa thì không sửa / xóa lại được
    await http()
      .patch(`/api/comments/${c.id}`)
      .set('Authorization', a.auth)
      .send({ content: 'x' })
      .expect(404);
  });

  it('xóa câu gốc còn trả lời => vẫn hiện deleted; không còn trả lời => biến mất', async () => {
    const owner = await newUser();
    const a = await newUser();
    const b = await newUser();
    const art = await newArtwork(owner.id);
    const withReply = (await post(a.auth, art, 'gốc có trả lời').expect(201))
      .body as CommentBody;
    const reply = (await post(b.auth, art, 'trả lời', withReply.id).expect(201))
      .body as CommentBody;
    const alone = (await post(a.auth, art, 'gốc đơn độc').expect(201))
      .body as CommentBody;

    await http()
      .delete(`/api/comments/${withReply.id}`)
      .set('Authorization', a.auth)
      .expect(204);
    await http()
      .delete(`/api/comments/${alone.id}`)
      .set('Authorization', a.auth)
      .expect(204);

    let got = (await list(art, a.auth).expect(200)).body as PageBody;
    expect(got.items).toHaveLength(1);
    expect(got.items[0]).toMatchObject({
      id: withReply.id,
      deleted: true,
      content: null,
      canEdit: false,
      canDelete: false,
      replyCount: 1,
    });
    // nội dung vẫn còn trong DB để kiểm tra lại
    const [row] = await ds.query<
      { content: string; deleted_at: Date | null }[]
    >(`SELECT content, deleted_at FROM comments WHERE id = $1`, [withReply.id]);
    expect(row.content).toBe('gốc có trả lời');
    expect(row.deleted_at).not.toBeNull();

    // xóa nốt câu trả lời cuối => câu gốc đã xóa biến mất
    await http()
      .delete(`/api/comments/${reply.id}`)
      .set('Authorization', b.auth)
      .expect(204);
    got = (await list(art, a.auth).expect(200)).body as PageBody;
    expect(got.items).toHaveLength(0);
  });

  it('likeCount / likedByMe lấy từ reaction_count và bảng reactions', async () => {
    const owner = await newUser();
    const a = await newUser();
    const art = await newArtwork(owner.id);
    const c = (await post(a.auth, art, 'được like').expect(201))
      .body as CommentBody;
    await ds.query(`UPDATE comments SET reaction_count = 3 WHERE id = $1`, [
      c.id,
    ]);
    const [{ ok }] = await ds.query<{ ok: boolean }[]>(
      `SELECT to_regclass('public.reactions') IS NOT NULL AS ok`,
    );
    if (ok) {
      await ds.query(
        `INSERT INTO reactions (user_id, target_type, target_id, target_owner_id)
         VALUES ($1, 'comment', $2, $1)`,
        [a.id, c.id],
      );
    }
    const item = ((await list(art, a.auth)).body as PageBody).items[0];
    expect(item.likeCount).toBe(3);
    expect(item.likedByMe).toBe(ok);
    const anon = ((await list(art)).body as PageBody).items[0];
    expect(anon.likedByMe).toBe(false);
    if (ok)
      await ds.query(`DELETE FROM reactions WHERE target_id = $1`, [c.id]);
  });

  it('mỗi lần tạo / xóa ghi 1 outbox social.comment.changed, count tính cả trả lời, trừ đã xóa', async () => {
    const owner = await newUser();
    const a = await newUser();
    const art = await newArtwork(owner.id);
    const root = (await post(a.auth, art, 'gốc').expect(201))
      .body as CommentBody;
    const reply = (await post(a.auth, art, 'trả lời', root.id).expect(201))
      .body as CommentBody;
    await http()
      .delete(`/api/comments/${reply.id}`)
      .set('Authorization', a.auth)
      .expect(204);

    const ev = await events(art);
    expect(ev.map((e) => e.payload.count)).toEqual([1, 2, 1]);
    expect(ev[0].payload.targetOwnerId).toBe(owner.id);
  });

  it('phân trang: 25 bình luận, pageSize=20 => trang 2 có 5 dòng, cũ trước mới sau', async () => {
    const owner = await newUser();
    const a = await newUser();
    const art = await newArtwork(owner.id);
    // chèn thẳng DB (API giới hạn 10 bình luận / phút / người)
    for (let i = 0; i < 25; i++) {
      await ds.query(
        `INSERT INTO comments (user_id, target_type, target_id, target_owner_id, content, created_at)
         VALUES ($1, 'artwork', $2, $3, $4, now() - ($5 || ' minutes')::interval)`,
        [a.id, art, owner.id, `c${i}`, String(100 - i)],
      );
    }
    const p1 = (await list(art, undefined, '&page=1&pageSize=20').expect(200))
      .body as PageBody;
    const p2 = (await list(art, undefined, '&page=2&pageSize=20').expect(200))
      .body as PageBody;
    expect(p1.items).toHaveLength(20);
    expect(p2.items).toHaveLength(5);
    expect(p1.total).toBe(25);
    const all = [...p1.items, ...p2.items].map((c) => c.content);
    expect(all).toEqual(Array.from({ length: 25 }, (_, i) => `c${i}`));
    await list(art, undefined, '&pageSize=51').expect(400);
  });

  it('chống spam: tối đa 10 bình luận / phút / người', async () => {
    const owner = await newUser();
    const a = await newUser();
    const other = await newUser();
    const art = await newArtwork(owner.id);
    for (let i = 0; i < 10; i++) await post(a.auth, art, `s${i}`).expect(201);
    await post(a.auth, art, 'thứ 11').expect(429);
    await post(other.auth, art, 'người khác vẫn gửi được').expect(201);
  });
});
