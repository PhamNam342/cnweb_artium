/**
 * E2E Moments phần 1 (issue 04): đăng / xóa / danh sách moment của tôi.
 * Chạy trên social_db thật. Cloudinary dùng khóa giả: chữ ký upload tính lại trong test,
 * getResource() (Admin API) và destroy() bị thay bằng mock.
 *   npm run test:e2e
 */
process.env.OUTBOX_RELAY_ENABLED = 'false';
process.env.EVENT_CONSUMERS_ENABLED = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'artium-test';
process.env.CLOUDINARY_API_KEY = '000000000000000';
process.env.CLOUDINARY_API_SECRET = 'e2e-cloudinary-secret';
process.env.CLOUDINARY_FOLDER = 'artium';
process.env.MOMENT_DAILY_LIMIT = '4';

import { configureServiceApp, UserRole } from '@app/common';
import {
  CloudinaryService,
  MediaResourceInfo,
  MediaResourceType,
} from '@app/storage';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { SocialModule } from '../src/social.module';

interface MomentBody {
  id: string;
  author: { id: string; fullName: string; avatarUrl: string | null };
  caption: string | null;
  mediaType: string;
  mediaUrl: string;
  thumbnailUrl: string;
  durationSec: number | null;
  artworks: { id: string; title: string }[];
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  viewCount: number;
  likedByMe: boolean;
  canDelete: boolean;
}
interface TicketBody {
  resourceType: string;
  uploadUrl: string;
  allowedFormats: string;
  maxBytes: number;
  maxDurationSec: number | null;
  items: { publicId: string }[];
}

describe('Moments (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const destroyed: [string, MediaResourceType][] = [];
  /** Thông tin "thật" Cloudinary trả về cho từng publicId (Admin API giả). */
  const resources = new Map<string, Partial<MediaResourceInfo>>();

  const me = { id: randomUUID(), email: `m-${Date.now()}@artium.test` };
  const other = { id: randomUUID(), email: `o-${Date.now()}@artium.test` };
  let ME: string;
  let OTHER: string;
  const myArtworks = [randomUUID(), randomUUID(), randomUUID()];
  const otherArtwork = randomUUID();
  const myDraft = randomUUID();

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const token = (u: { id: string; email: string }) =>
    jwt.sign({ sub: u.id, email: u.email, role: UserRole.Seller, ev: true });

  const sign = (publicId: string, version: number) =>
    createHash('sha1')
      .update(
        `public_id=${publicId}&version=${version}${process.env.CLOUDINARY_API_SECRET}`,
      )
      .digest('hex');

  /** Giả lập: xin vé → upload lên Cloudinary → nhận {publicId, version, signature}. */
  const upload = async (
    t: string,
    mediaType: 'image' | 'video',
    info: Partial<MediaResourceInfo> = {},
  ) => {
    const ticket = (
      await http()
        .post('/api/moments/upload-ticket')
        .set(auth(t))
        .send({ mediaType })
        .expect(200)
    ).body as TicketBody;
    const publicId = ticket.items[0].publicId;
    const version = 1764000000;
    resources.set(publicId, {
      format: mediaType === 'video' ? 'mp4' : 'jpg',
      bytes: 2_000_000,
      duration: mediaType === 'video' ? 45 : null,
      ...info,
    });
    return {
      publicId,
      version,
      signature: sign(publicId, version),
      mediaType,
    };
  };

  const post = (t: string, body: object) =>
    http().post('/api/moments').set(auth(t)).send(body);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);
    const cloud = app.get(CloudinaryService);
    jest.spyOn(cloud, 'getResource').mockImplementation((publicId: string) => {
      const r = resources.get(publicId);
      return Promise.resolve(
        r
          ? {
              publicId,
              version: 1764000000,
              format: 'jpg',
              bytes: 1,
              width: 1080,
              height: 1920,
              duration: null,
              ...r,
            }
          : null,
      );
    });
    jest
      .spyOn(cloud, 'destroy')
      .mockImplementation(
        (ids: string[], type: MediaResourceType = 'image') => {
          ids.forEach((id) => destroyed.push([id, type]));
          return Promise.resolve();
        },
      );
    ME = token(me);
    OTHER = token(other);

    await ds.query(
      `INSERT INTO user_summaries (user_id, full_name, avatar_url, seller_slug, updated_at)
       VALUES ($1, 'Nghệ sĩ Moment', NULL, 'nghe-si-moment', now())`,
      [me.id],
    );
    const art = (id: string, seller: string, title: string, pub: boolean) =>
      ds.query(
        `INSERT INTO artwork_summaries (artwork_id, seller_id, title, cover_image_url, is_public, updated_at)
         VALUES ($1, $2, $3, NULL, $4, now())`,
        [id, seller, title, pub],
      );
    await art(myArtworks[0], me.id, 'Tác phẩm A', true);
    await art(myArtworks[1], me.id, 'Tác phẩm B', true);
    await art(myArtworks[2], me.id, 'Tác phẩm C', true);
    await art(otherArtwork, other.id, 'Của người khác', true);
    await art(myDraft, me.id, 'Bản nháp', false);
  });

  afterAll(async () => {
    const users = [me.id, other.id];
    await ds.query(`DELETE FROM follows WHERE follower_id = ANY($1)`, [users]);
    await ds.query(`DELETE FROM reactions WHERE user_id = ANY($1)`, [users]);
    await ds.query(`DELETE FROM moments WHERE user_id = ANY($1)`, [users]);
    await ds.query(`DELETE FROM user_summaries WHERE user_id = ANY($1)`, [
      users,
    ]);
    await ds.query(`DELETE FROM artwork_summaries WHERE seller_id = ANY($1)`, [
      users,
    ]);
    await app.close();
  });

  /** Xóa moment của tôi giữa các test để không chạm giới hạn mỗi ngày. */
  const clearMine = () =>
    ds.query(`DELETE FROM moments WHERE user_id = $1`, [me.id]);

  describe('Vé upload', () => {
    it('chưa đăng nhập → 401', async () => {
      await http()
        .post('/api/moments/upload-ticket')
        .send({ mediaType: 'image' })
        .expect(401);
      await http().post('/api/moments').send({}).expect(401);
      await http().get('/api/moments/me').expect(401);
      await http().delete(`/api/moments/${randomUUID()}`).expect(401);
    });

    it('ảnh dùng /image/upload, video dùng /video/upload, trong thư mục riêng', async () => {
      const img = (
        await http()
          .post('/api/moments/upload-ticket')
          .set(auth(ME))
          .send({ mediaType: 'image' })
          .expect(200)
      ).body as TicketBody;
      expect(img.uploadUrl).toBe(
        'https://api.cloudinary.com/v1_1/artium-test/image/upload',
      );
      expect(img.maxBytes).toBe(10 * 1024 * 1024);
      expect(img.maxDurationSec).toBeNull();
      expect(img.items[0].publicId.startsWith(`artium/moments/${me.id}/`)).toBe(
        true,
      );

      const vid = (
        await http()
          .post('/api/moments/upload-ticket')
          .set(auth(ME))
          .send({ mediaType: 'video' })
          .expect(200)
      ).body as TicketBody;
      expect(vid.resourceType).toBe('video');
      expect(vid.uploadUrl).toBe(
        'https://api.cloudinary.com/v1_1/artium-test/video/upload',
      );
      expect(vid.allowedFormats).toBe('mp4,mov,webm');
      expect(vid.maxDurationSec).toBe(60);
    });

    it('mediaType lạ → 400', async () => {
      await http()
        .post('/api/moments/upload-ticket')
        .set(auth(ME))
        .send({ mediaType: 'audio' })
        .expect(400);
    });
  });

  describe('Đăng moment', () => {
    afterEach(clearMine);

    it('ảnh hợp lệ → 201, hết hạn sau 24 giờ, có URL ảnh và ảnh nhỏ', async () => {
      const media = await upload(ME, 'image');
      const res = await post(ME, { media, caption: '  Đang vẽ dở  ' }).expect(
        201,
      );
      const b = res.body as MomentBody;
      expect(b.mediaType).toBe('image');
      expect(b.caption).toBe('Đang vẽ dở');
      expect(b.author).toMatchObject({ id: me.id, fullName: 'Nghệ sĩ Moment' });
      expect(b.mediaUrl).toContain(`/image/upload/`);
      expect(b.mediaUrl).toContain(media.publicId);
      expect(b.thumbnailUrl).toContain('c_fill,w_400,h_400');
      expect(b.durationSec).toBeNull();
      expect(b.expired).toBe(false);
      expect(b.canDelete).toBe(true);
      const hours =
        (Date.parse(b.expiresAt) - Date.parse(b.createdAt)) / 3_600_000;
      expect(hours).toBeCloseTo(24, 5);
    });

    it('video 45 giây → 201; URL mp4 và ảnh đại diện jpg', async () => {
      const media = await upload(ME, 'video', { duration: 45 });
      const b = (await post(ME, { media }).expect(201)).body as MomentBody;
      expect(b.mediaType).toBe('video');
      expect(b.durationSec).toBe(45);
      expect(b.mediaUrl).toMatch(/\/video\/upload\/.*\.mp4$/);
      expect(b.thumbnailUrl).toMatch(/\/video\/upload\/so_0,.*\.jpg$/);
    });

    it('video 61 giây → 400 và file bị xóa trên Cloudinary', async () => {
      const media = await upload(ME, 'video', { duration: 61 });
      const res = await post(ME, { media }).expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Video dài hơn 60 giây',
      );
      expect(destroyed).toContainEqual([media.publicId, 'video']);
    });

    it('video 3 giây → 201; không đọc được thời lượng → 400 với lý do riêng', async () => {
      const short = await upload(ME, 'video', { duration: 3.04 });
      const b = (await post(ME, { media: short }).expect(201))
        .body as MomentBody;
      expect(b.durationSec).toBe(3.04);
      const unknown = await upload(ME, 'video', { duration: null });
      const res = await post(ME, { media: unknown }).expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Không đọc được thời lượng video, hãy thử video khác',
      );
    });

    it('video 120 MB / định dạng lạ → 400', async () => {
      const big = await upload(ME, 'video', { bytes: 120 * 1024 * 1024 });
      await post(ME, { media: big }).expect(400);
      const avi = await upload(ME, 'video', { format: 'avi' });
      await post(ME, { media: avi }).expect(400);
      const hugeImg = await upload(ME, 'image', { bytes: 11 * 1024 * 1024 });
      const res = await post(ME, { media: hugeImg }).expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Ảnh tối đa 10 MB',
      );
    });

    it('chữ ký sai, hoặc file nằm trong thư mục người khác → 400', async () => {
      const media = await upload(ME, 'image');
      await post(ME, { media: { ...media, signature: 'x'.repeat(40) } }).expect(
        400,
      );
      const othersFile = await upload(OTHER, 'image');
      await post(ME, { media: othersFile }).expect(400);
    });

    it('file không có trên Cloudinary → 400', async () => {
      const media = await upload(ME, 'image');
      resources.delete(media.publicId);
      const res = await post(ME, { media }).expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Không tìm thấy tệp đã tải lên',
      );
    });

    it('gắn tác phẩm: đúng thứ tự gửi lên', async () => {
      const media = await upload(ME, 'image');
      const b = (
        await post(ME, {
          media,
          artworkIds: [myArtworks[1], myArtworks[0]],
        }).expect(201)
      ).body as MomentBody;
      expect(b.artworks.map((a) => a.title)).toEqual([
        'Tác phẩm B',
        'Tác phẩm A',
      ]);
    });

    it('gắn tác phẩm của người khác / bản nháp → 400 và xóa file', async () => {
      for (const id of [otherArtwork, myDraft, randomUUID()]) {
        const media = await upload(ME, 'image');
        const res = await post(ME, { media, artworkIds: [id] }).expect(400);
        expect((res.body as { message: string }).message).toBe(
          'Tác phẩm gắn kèm không hợp lệ',
        );
        expect(destroyed).toContainEqual([media.publicId, 'image']);
      }
    });

    it('gắn 6 tác phẩm / id trùng / id không phải UUID → 400', async () => {
      const media = await upload(ME, 'image');
      const six = Array.from({ length: 6 }, () => randomUUID());
      await post(ME, { media, artworkIds: six }).expect(400);
      await post(ME, {
        media,
        artworkIds: [myArtworks[0], myArtworks[0]],
      }).expect(400);
      await post(ME, { media, artworkIds: ['abc'] }).expect(400);
    });

    it('chú thích 501 ký tự → 400; toàn khoảng trắng → null', async () => {
      const media = await upload(ME, 'image');
      await post(ME, { media, caption: 'a'.repeat(501) }).expect(400);
      const b = (await post(ME, { media, caption: '   ' }).expect(201))
        .body as MomentBody;
      expect(b.caption).toBeNull();
    });

    it('thiếu media / mediaType sai → 400', async () => {
      await post(ME, {}).expect(400);
      const media = await upload(ME, 'image');
      await post(ME, { media: { ...media, mediaType: 'gif' } }).expect(400);
    });

    it('vượt giới hạn mỗi ngày (4) → 429 và xóa file', async () => {
      for (let i = 0; i < 4; i++) {
        await post(ME, { media: await upload(ME, 'image') }).expect(201);
      }
      const media = await upload(ME, 'image');
      const res = await post(ME, { media }).expect(429);
      expect((res.body as { message: string }).message).toBe(
        'Bạn đã đăng quá nhiều moment hôm nay',
      );
      expect(destroyed).toContainEqual([media.publicId, 'image']);
    });
  });

  describe('Xóa và danh sách', () => {
    afterAll(clearMine);

    it('người khác xóa → 403; không tồn tại → 404; chủ xóa → 204 và xóa file', async () => {
      const media = await upload(ME, 'video');
      const b = (
        await post(ME, { media, artworkIds: [myArtworks[0]] }).expect(201)
      ).body as MomentBody;
      await http().delete(`/api/moments/${b.id}`).set(auth(OTHER)).expect(403);
      await http()
        .delete(`/api/moments/${randomUUID()}`)
        .set(auth(ME))
        .expect(404);
      await http().delete(`/api/moments/${b.id}`).set(auth(ME)).expect(204);
      expect(destroyed).toContainEqual([media.publicId, 'video']);
      const left = await ds.query<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM moment_artworks WHERE moment_id = $1`,
        [b.id],
      );
      expect(left[0].n).toBe(0);
      await http().delete(`/api/moments/not-a-uuid`).set(auth(ME)).expect(400);
    });

    it('me?status=active / expired chỉ trả đúng loại, mới nhất trước', async () => {
      const a1 = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      const a2 = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      const old = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      await ds.query(
        `UPDATE moments SET expires_at = now() - interval '1 hour' WHERE id = $1`,
        [old.id],
      );

      const active = (
        await http().get('/api/moments/me').set(auth(ME)).expect(200)
      ).body as { items: MomentBody[]; total: number };
      expect(active.items.map((x) => x.id)).toEqual([a2.id, a1.id]);
      expect(active.total).toBe(2);

      const expired = (
        await http()
          .get('/api/moments/me')
          .query({ status: 'expired' })
          .set(auth(ME))
          .expect(200)
      ).body as { items: MomentBody[] };
      expect(expired.items.map((x) => x.id)).toEqual([old.id]);
      expect(expired.items[0].expired).toBe(true);

      const others = (
        await http().get('/api/moments/me').set(auth(OTHER)).expect(200)
      ).body as { total: number };
      expect(others.total).toBe(0);

      await http()
        .get('/api/moments/me')
        .query({ status: 'all' })
        .set(auth(ME))
        .expect(400);
    });

    it('tác phẩm gắn kèm bị gỡ sau đó thì không còn hiện trong moment', async () => {
      await clearMine();
      const b = (
        await post(ME, {
          media: await upload(ME, 'image'),
          artworkIds: [myArtworks[2]],
        }).expect(201)
      ).body as MomentBody;
      expect(b.artworks).toHaveLength(1);
      await ds.query(
        `UPDATE artwork_summaries SET is_public = false WHERE artwork_id = $1`,
        [myArtworks[2]],
      );
      const list = (
        await http().get('/api/moments/me').set(auth(ME)).expect(200)
      ).body as { items: MomentBody[] };
      expect(list.items[0].artworks).toEqual([]);
    });
  });

  describe('Feed công khai (issue 05)', () => {
    afterAll(clearMine);

    type FeedBody = { items: MomentBody[]; total: number };
    const ids = (b: FeedBody) => b.items.map((x) => x.id);

    it('khách xem được moment còn hạn; moment hết hạn / lưu trữ không hiện', async () => {
      await clearMine();
      const live = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      const old = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      const hidden = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      await ds.query(
        `UPDATE moments SET expires_at = now() - interval '1 minute' WHERE id = $1`,
        [old.id],
      );
      await ds.query(`UPDATE moments SET is_archived = true WHERE id = $1`, [
        hidden.id,
      ]);

      const feed = (
        await http()
          .get('/api/moments/feed')
          .query({ pageSize: 50 })
          .expect(200)
      ).body as FeedBody;
      expect(ids(feed)).toContain(live.id);
      expect(ids(feed)).not.toContain(old.id);
      expect(ids(feed)).not.toContain(hidden.id);
      const mine = feed.items.find((x) => x.id === live.id)!;
      expect(mine.author).toMatchObject({
        id: me.id,
        fullName: 'Nghệ sĩ Moment',
      });
      expect(mine.canDelete).toBe(false);
      expect(mine.likedByMe).toBe(false);
      expect(mine.viewCount).toBe(0);
    });

    it('scope=following: khách → 401; chỉ thấy người mình theo dõi', async () => {
      await clearMine();
      const b = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      await http()
        .get('/api/moments/feed')
        .query({ scope: 'following' })
        .expect(401);
      await http()
        .get('/api/moments/feed')
        .query({ scope: 'friends' })
        .expect(400);

      const before = (
        await http()
          .get('/api/moments/feed')
          .query({ scope: 'following' })
          .set(auth(OTHER))
          .expect(200)
      ).body as FeedBody;
      expect(ids(before)).not.toContain(b.id);

      await ds.query(
        `INSERT INTO follows (follower_id, followee_id) VALUES ($1, $2)`,
        [other.id, me.id],
      );
      const after = (
        await http()
          .get('/api/moments/feed')
          .query({ scope: 'following' })
          .set(auth(OTHER))
          .expect(200)
      ).body as FeedBody;
      expect(ids(after)).toEqual([b.id]);
    });

    it('moment theo người dùng: chỉ của người đó, có likedByMe; chủ thấy canDelete; tài khoản bị khóa thì ẩn', async () => {
      await clearMine();
      const b = (
        await post(ME, { media: await upload(ME, 'image') }).expect(201)
      ).body as MomentBody;
      await post(OTHER, { media: await upload(OTHER, 'image') }).expect(201);
      await ds.query(
        `INSERT INTO reactions (user_id, target_type, target_id, target_owner_id)
         VALUES ($1, 'moment', $2, $3)`,
        [other.id, b.id, me.id],
      );

      const guest = (await http().get(`/api/moments/user/${me.id}`).expect(200))
        .body as FeedBody;
      expect(ids(guest)).toEqual([b.id]);
      expect(guest.items[0].likedByMe).toBe(false);

      const byOther = (
        await http()
          .get(`/api/moments/user/${me.id}`)
          .set(auth(OTHER))
          .expect(200)
      ).body as FeedBody;
      expect(byOther.items[0].likedByMe).toBe(true);
      expect(byOther.items[0].canDelete).toBe(false);

      const byOwner = (
        await http().get(`/api/moments/user/${me.id}`).set(auth(ME)).expect(200)
      ).body as FeedBody;
      expect(byOwner.items[0].canDelete).toBe(true);

      await ds.query(
        `UPDATE user_summaries SET is_active = false WHERE user_id = $1`,
        [me.id],
      );
      const locked = (
        await http().get(`/api/moments/user/${me.id}`).expect(200)
      ).body as FeedBody;
      expect(locked.total).toBe(0);
      const feed = (
        await http()
          .get('/api/moments/feed')
          .query({ pageSize: 50 })
          .expect(200)
      ).body as FeedBody;
      expect(ids(feed)).not.toContain(b.id);
      await ds.query(
        `UPDATE user_summaries SET is_active = true WHERE user_id = $1`,
        [me.id],
      );

      await http().get('/api/moments/user/abc').expect(400);
      await ds.query(`DELETE FROM moments WHERE user_id = $1`, [other.id]);
    });
  });
});
