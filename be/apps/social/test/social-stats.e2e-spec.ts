/**
 * E2E số liệu social cho trang Summary của nghệ sĩ: GET /api/social-stats/me.
 *   npm run test:e2e
 */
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

describe('Social stats (e2e)', () => {
  let app: INestApplication<App>;
  let ds: DataSource;
  let jwt: JwtService;
  const artist = randomUUID();
  const fans = [randomUUID(), randomUUID(), randomUUID()];
  const eventIds = [randomUUID(), randomUUID(), randomUUID()];
  const t = (id: string, role: UserRole) => ({
    Authorization: `Bearer ${jwt.sign({ sub: id, email: `${id}@t.test`, role, ev: true })}`,
  });
  const http = () => request(app.getHttpServer());
  const loc = '{"mode":"online","url":"https://meet.example"}';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SocialModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureServiceApp(app, 'Social');
    await app.init();
    ds = app.get(DataSource);
    jwt = app.get(JwtService);

    // 2 người theo dõi trong kỳ + 1 người theo dõi từ lâu.
    await ds.query(
      `INSERT INTO follows (follower_id, followee_id, created_at)
       VALUES ($1, $4, now()), ($2, $4, now() - interval '1 day'), ($3, $4, now() - interval '60 days')`,
      [...fans, artist],
    );
    // Sắp diễn ra (2), đã qua (1).
    await ds.query(
      `INSERT INTO events (id, organizer_id, title, type, status, starts_at, ends_at, location, published_at, capacity)
       VALUES ($1, $4, 'Triển lãm mùa đông', 'exhibition', 'published', now() + interval '3 days', now() + interval '4 days', $5, now(), 50),
              ($2, $4, 'Workshop', 'workshop', 'published', now() + interval '1 day', now() + interval '1 day 2 hours', $5, now(), NULL),
              ($3, $4, 'Đã qua', 'talk', 'published', now() - interval '3 days', now() - interval '2 days', $5, now() - interval '5 days', NULL)`,
      [...eventIds, artist, loc],
    );
    await ds.query(
      `INSERT INTO event_registrations (event_id, user_id, status, guest_count, created_at)
       VALUES ($1, $3, 'registered', 2, now()),
              ($1, $4, 'cancelled', 1, now()),
              ($2, $3, 'registered', 1, now() - interval '100 days')`,
      [eventIds[0], eventIds[1], fans[0], fans[1]],
    );
  });

  afterAll(async () => {
    await ds.query(`DELETE FROM events WHERE id = ANY($1)`, [eventIds]);
    await ds.query(`DELETE FROM follows WHERE followee_id = $1`, [artist]);
    await app.close();
  });

  it('chỉ nghệ sĩ; người theo dõi, lượt đăng ký trong kỳ, sự kiện sắp tới', async () => {
    await http().get('/api/social-stats/me').expect(401);
    await http()
      .get('/api/social-stats/me')
      .set(t(fans[0], UserRole.Collector))
      .expect(403);
    const res = await http()
      .get('/api/social-stats/me?days=7')
      .set(t(artist, UserRole.Seller))
      .expect(200);
    const body = res.body as {
      followers: number;
      newFollowers: number;
      dailyFollowers: { followers: number }[];
      registrations: number;
      upcomingEvents: { id: string; registeredCount: number }[];
    };
    expect(body.followers).toBe(3);
    expect(body.newFollowers).toBe(2);
    expect(body.dailyFollowers).toHaveLength(7);
    expect(body.dailyFollowers.reduce((n, d) => n + d.followers, 0)).toBe(2);
    expect(body.registrations).toBe(2);
    expect(body.upcomingEvents.map((e) => e.id)).toEqual([
      eventIds[1],
      eventIds[0],
    ]);
    await http()
      .get('/api/social-stats/me?days=1')
      .set(t(artist, UserRole.Seller))
      .expect(400);
  });
});
