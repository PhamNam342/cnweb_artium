import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import { EventRegisteredPayload, SocialEvents } from '@app/contracts';
import { OutboxService } from '@app/database';
import { MailService } from '@app/mail';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { NotificationTypes } from '../notifications/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import {
  INVITES_PER_EVENT_MAX,
  InvitesQueryDto,
  RsvpDto,
  SendInvitesDto,
} from './dto/invite.dto';
import {
  EventInvite,
  InviteDelivery,
  InviteRsvp,
} from './entities/event-invite.entity';
import {
  EventRegistration,
  RegistrationSource,
  RegistrationStatus,
} from './entities/event-registration.entity';
import { Event, EventStatus } from './entities/event.entity';
import { eventCancelledEmail, eventInviteEmail } from './event-emails';
import { EVENT_NOT_FOUND } from './event-rules';
import {
  EventDetailView,
  EventPerson,
  EventsService,
  MyRegistrationView,
} from './events.service';

export interface InviteView {
  id: string;
  email: string;
  name: string | null;
  /** Tài khoản Artium cùng email ("Trên Artium?"); null = chưa có tài khoản. */
  user: EventPerson | null;
  rsvp: InviteRsvp;
  delivery: InviteDelivery;
  deliveryError: string | null;
  invitedAt: string;
  lastSentAt: string | null;
  respondedAt: string | null;
}

export interface InviteStats {
  invited: number;
  pending: number;
  going: number;
  maybe: number;
  notGoing: number;
  failed: number;
}

export interface InvitesPage extends Page<InviteView> {
  stats: InviteStats;
}

export interface SendInvitesResult {
  /** Lời mời mới đã tạo. */
  invited: number;
  /** Bỏ qua: đã mời trước đó, trùng trong danh sách, hoặc là chính người tổ chức. */
  skipped: number;
  /** Gửi email thất bại (vẫn giữ lời mời, có thể gửi lại). */
  failed: number;
}

/** Trang RSVP công khai (mở bằng link trong email, không cần đăng nhập). */
export interface InvitationView {
  event: EventDetailView;
  invite: {
    email: string;
    name: string | null;
    rsvp: InviteRsvp;
    respondedAt: string | null;
    onArtium: boolean;
  };
  /** Đăng ký đang có của người được mời (nếu đã phản hồi "Tham dự"). */
  registration: MyRegistrationView | null;
}

export interface EmailPreview {
  subject: string;
  html: string;
}

/** Gửi song song tối đa n email một lúc. */
const MAIL_CONCURRENCY = 5;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString('base64url');
  return { token, hash: hashToken(token) };
}

async function inBatches<T>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.allSettled(items.slice(i, i + size).map(fn));
  }
}

/**
 * Mời khách vào sự kiện qua email (Figma "Invite to Event Modal") và phản hồi RSVP.
 * - Mời: chỉ sự kiện đã đăng, chưa kết thúc. Mỗi email 1 lời mời / sự kiện.
 * - RSVP "Tham dự" tạo đăng ký (nguồn 'invite'), theo đúng giới hạn chỗ / danh sách chờ;
 *   đổi sang "Có thể" / "Không tham dự" thì hủy đăng ký đó và đôn danh sách chờ.
 * - Hủy sự kiện: gửi email báo hủy cho người được mời và khách đăng ký bằng email.
 */
@Injectable()
export class EventInvitesService {
  private readonly logger = new Logger(EventInvitesService.name);
  private readonly webOrigin: string;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly events: EventsService,
    private readonly notifications: NotificationsService,
    private readonly outbox: OutboxService,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    this.webOrigin = config
      .get<string>('WEB_ORIGIN', 'http://localhost:5173')
      .replace(/\/+$/, '');
  }

  /* ------------------------------------------------------------------ */
  /* Người tổ chức                                                        */
  /* ------------------------------------------------------------------ */

  async send(
    user: AuthUser,
    eventId: string,
    dto: SendInvitesDto,
  ): Promise<SendInvitesResult> {
    const own = (user.email ?? '').toLowerCase();
    const unique = new Map<string, string | null>();
    for (const r of dto.recipients) {
      if (r.email === own || unique.has(r.email)) continue;
      unique.set(r.email, r.name ?? null);
    }
    const skippedUpfront = dto.recipients.length - unique.size;

    const created: { invite: EventInvite; token: string }[] = [];
    const ev = await this.ds.transaction(async (m) => {
      const ev = await this.events.own(m, user, eventId, true);
      this.assertInvitable(ev);
      const emails = [...unique.keys()];
      const existing = emails.length
        ? await m.getRepository(EventInvite).find({
            select: { email: true },
            where: { eventId, email: In(emails) },
          })
        : [];
      const taken = new Set(existing.map((e) => e.email));
      const fresh = emails.filter((e) => !taken.has(e));
      const count = await m.getRepository(EventInvite).count({
        where: { eventId },
      });
      if (count + fresh.length > INVITES_PER_EVENT_MAX) {
        throw new BadRequestException(
          `Mỗi sự kiện mời tối đa ${INVITES_PER_EVENT_MAX} người (đã mời ${count})`,
        );
      }
      const accounts = await this.accountsByEmail(m, fresh);
      for (const email of fresh) {
        const { token, hash } = newToken();
        const invite = m.getRepository(EventInvite).create({
          eventId,
          email,
          name: unique.get(email) ?? accounts.get(email)?.name ?? null,
          userId: accounts.get(email)?.id ?? null,
          tokenHash: hash,
        });
        created.push({ invite, token });
      }
      if (created.length) {
        await m.getRepository(EventInvite).save(created.map((c) => c.invite));
      }
      return ev;
    });

    const host = await this.hostName(ev.organizerId);
    let failed = 0;
    await inBatches(created, MAIL_CONCURRENCY, async ({ invite, token }) => {
      const ok = await this.deliver(ev, host, invite, token, dto.message);
      if (!ok) failed++;
    });
    return {
      invited: created.length,
      skipped: skippedUpfront + (unique.size - created.length),
      failed,
    };
  }

  /** Gửi lại lời mời (token mới, link cũ hết hiệu lực). */
  async resend(
    user: AuthUser,
    eventId: string,
    inviteId: string,
  ): Promise<InviteView> {
    const { ev, invite, token } = await this.ds.transaction(async (m) => {
      const ev = await this.events.own(m, user, eventId);
      this.assertInvitable(ev);
      const invite = await this.ownInvite(m, eventId, inviteId);
      const { token, hash } = newToken();
      invite.tokenHash = hash;
      await m.save(invite);
      return { ev, invite, token };
    });
    await this.deliver(ev, await this.hostName(ev.organizerId), invite, token);
    return this.view(invite.id);
  }

  /** Thu hồi lời mời. Đăng ký đã tạo từ lời mời (nếu có) vẫn giữ. */
  async revoke(
    user: AuthUser,
    eventId: string,
    inviteId: string,
  ): Promise<void> {
    await this.ds.transaction(async (m) => {
      await this.events.own(m, user, eventId);
      const invite = await this.ownInvite(m, eventId, inviteId);
      await m.remove(invite);
    });
  }

  async list(
    user: AuthUser,
    eventId: string,
    q: InvitesQueryDto,
  ): Promise<InvitesPage> {
    await this.events.own(this.ds.manager, user, eventId);
    const qb = this.ds
      .getRepository(EventInvite)
      .createQueryBuilder('i')
      .where('i.event_id = :eventId', { eventId })
      .orderBy('i.invited_at', 'DESC')
      .addOrderBy('i.id', 'ASC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    if (q.rsvp) qb.andWhere('i.rsvp = :rsvp', { rsvp: q.rsvp });
    if (q.delivery) {
      qb.andWhere('i.delivery = :delivery', { delivery: q.delivery });
    }
    if (q.q) {
      qb.andWhere(`(i.email ILIKE :q OR i.name ILIKE :q)`, {
        q: `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      });
    }
    const [rows, total] = await qb.getManyAndCount();
    const people = await this.events.people(
      rows.map((r) => r.userId).filter((x): x is string => !!x),
    );
    const [stats] = await this.ds.query<InviteStats[]>(
      `SELECT count(*)::int AS invited,
              count(*) FILTER (WHERE rsvp = 'pending')::int AS pending,
              count(*) FILTER (WHERE rsvp = 'going')::int AS going,
              count(*) FILTER (WHERE rsvp = 'maybe')::int AS maybe,
              count(*) FILTER (WHERE rsvp = 'not_going')::int AS "notGoing",
              count(*) FILTER (WHERE delivery = 'failed')::int AS failed
         FROM event_invites WHERE event_id = $1`,
      [eventId],
    );
    return {
      ...toPage(
        rows.map((r) => this.toView(r, people)),
        total,
        q,
      ),
      stats,
    };
  }

  /** Xem trước email mời (người nhận mẫu "{Tên}", link RSVP giả). */
  async preview(user: AuthUser, eventId: string): Promise<EmailPreview> {
    const ev = await this.events.own(this.ds.manager, user, eventId);
    const mail = eventInviteEmail({
      ...this.mailEventFields(ev, await this.hostName(ev.organizerId)),
      recipientName: '{Tên}',
      rsvpUrl: `${this.webOrigin}/events/${ev.id}`,
    });
    return { subject: mail.subject, html: mail.html };
  }

  /* ------------------------------------------------------------------ */
  /* Người được mời (công khai, xác thực bằng token)                     */
  /* ------------------------------------------------------------------ */

  async invitation(token: string): Promise<InvitationView> {
    const invite = await this.ds
      .getRepository(EventInvite)
      .findOne({ where: { tokenHash: hashToken(token) } });
    if (!invite)
      throw new NotFoundException('Lời mời không tồn tại hoặc đã hết hiệu lực');
    return this.invitationView(invite);
  }

  async rsvp(token: string, dto: RsvpDto): Promise<InvitationView> {
    const found = await this.ds
      .getRepository(EventInvite)
      .findOne({ where: { tokenHash: hashToken(token) } });
    if (!found)
      throw new NotFoundException('Lời mời không tồn tại hoặc đã hết hiệu lực');
    const guests = dto.guestCount ?? 1;

    await this.ds.transaction(async (m) => {
      const ev = await this.events.visibleForUpdate(m, found.eventId);
      this.events.assertOpen(ev);
      const invite = await m.getRepository(EventInvite).findOneOrFail({
        where: { id: found.id },
        lock: { mode: 'pessimistic_write' },
      });
      const repo = m.getRepository(EventRegistration);
      const reg = await repo.findOne({
        where: invite.userId
          ? { eventId: ev.id, userId: invite.userId }
          : { eventId: ev.id, guestEmail: invite.email },
      });
      const active = !!reg && reg.status !== RegistrationStatus.Cancelled;

      if (dto.response === 'going') {
        if (invite.userId === ev.organizerId) {
          throw new BadRequestException(
            'Bạn là người tổ chức, không cần đăng ký',
          );
        }
        if (!active) {
          await this.registerInvitee(m, ev, invite, reg, guests);
        }
      } else if (active) {
        // Đổi ý ("Có thể" / "Không tham dự"): nhả chỗ và đôn danh sách chờ.
        const wasRegistered = reg.status === RegistrationStatus.Registered;
        await repo.update(reg.id, { status: RegistrationStatus.Cancelled });
        if (wasRegistered) {
          ev.registeredCount = Math.max(0, ev.registeredCount - reg.guestCount);
          await m.save(ev);
          await this.events.promote(m, ev);
        }
      }
      invite.rsvp = dto.response as InviteRsvp;
      invite.respondedAt = new Date();
      await m.save(invite);
    });
    return this.invitation(token);
  }

  /* ------------------------------------------------------------------ */
  /* Hủy sự kiện                                                          */
  /* ------------------------------------------------------------------ */

  /**
   * Gửi email báo hủy (Figma "Canceled event email") cho người được mời (trừ ai đã
   * từ chối) và khách đăng ký bằng email. Người có tài khoản đã nhận thông báo trong app,
   * nhưng nếu họ được mời qua email thì vẫn nhận email.
   */
  async notifyCancelled(eventId: string): Promise<number> {
    const ev = await this.ds
      .getRepository(Event)
      .findOne({ where: { id: eventId } });
    if (!ev || ev.status !== EventStatus.Cancelled) return 0;
    const rows = await this.ds.query<{ email: string; name: string | null }[]>(
      `SELECT DISTINCT ON (email) email, name FROM (
         SELECT i.email, i.name FROM event_invites i
          WHERE i.event_id = $1 AND i.rsvp <> 'not_going'
         UNION ALL
         SELECT lower(r.guest_email), r.guest_name FROM event_registrations r
          WHERE r.event_id = $1 AND r.user_id IS NULL AND r.guest_email IS NOT NULL
            AND r.status IN ('registered', 'waitlisted')
       ) x ORDER BY email, name NULLS LAST`,
      [ev.id],
    );
    const host = await this.hostName(ev.organizerId);
    const browseUrl = `${this.webOrigin}/events`;
    let sent = 0;
    await inBatches(rows, MAIL_CONCURRENCY, async (r) => {
      const mail = eventCancelledEmail({
        recipientName: r.name,
        hostName: host,
        title: ev.title,
        browseUrl,
      });
      try {
        await this.mail.send({
          to: r.email,
          ...mail,
          fromName: `${host} qua Artium`,
        });
        sent++;
      } catch (err) {
        this.logger.warn(
          `Gửi email hủy sự kiện tới ${r.email} lỗi: ${String(err)}`,
        );
      }
    });
    return sent;
  }

  /* ------------------------------------------------------------------ */
  /* Nội bộ                                                              */
  /* ------------------------------------------------------------------ */

  private assertInvitable(ev: Event): void {
    if (ev.status === EventStatus.Draft) {
      throw new BadRequestException('Đăng sự kiện trước khi gửi lời mời');
    }
    if (ev.status === EventStatus.Cancelled) {
      throw new BadRequestException('Sự kiện đã bị hủy');
    }
    if (ev.endsAt.getTime() <= Date.now()) {
      throw new BadRequestException('Sự kiện đã kết thúc');
    }
    if (ev.moderationHiddenAt) {
      throw new BadRequestException('Sự kiện đang bị quản trị viên ẩn');
    }
  }

  private async ownInvite(
    m: EntityManager,
    eventId: string,
    inviteId: string,
  ): Promise<EventInvite> {
    const invite = await m
      .getRepository(EventInvite)
      .findOne({ where: { id: inviteId, eventId } });
    if (!invite) throw new NotFoundException('Không tìm thấy lời mời');
    return invite;
  }

  private async registerInvitee(
    m: EntityManager,
    ev: Event,
    invite: EventInvite,
    existing: EventRegistration | null,
    guests: number,
  ): Promise<void> {
    const repo = m.getRepository(EventRegistration);
    const fits =
      ev.capacity === null || ev.registeredCount + guests <= ev.capacity;
    const status = fits
      ? RegistrationStatus.Registered
      : RegistrationStatus.Waitlisted;
    const guestFields = invite.userId
      ? {}
      : { guestName: invite.name, guestEmail: invite.email };
    if (existing) {
      await repo.update(existing.id, {
        ...guestFields,
        status,
        guestCount: guests,
        source: RegistrationSource.Invite,
        checkedInAt: null,
        checkedInBy: null,
        createdAt: new Date(),
      });
    } else {
      await repo.insert({
        eventId: ev.id,
        userId: invite.userId,
        ...guestFields,
        guestCount: guests,
        status,
        source: RegistrationSource.Invite,
      });
    }
    if (fits) {
      ev.registeredCount += guests;
      await m.save(ev);
    }
    if (invite.userId) {
      await this.outbox.enqueue(m, {
        aggregateType: 'Event',
        aggregateId: ev.id,
        type: SocialEvents.EventRegistered,
        payload: {
          eventId: ev.id,
          eventTitle: ev.title,
          organizerId: ev.organizerId,
          userId: invite.userId,
          status: fits ? 'registered' : 'waitlisted',
        } satisfies EventRegisteredPayload,
      });
      await this.notifications.create(m, {
        userId: invite.userId,
        actorId: ev.organizerId,
        type: fits
          ? NotificationTypes.EventRegistered
          : NotificationTypes.EventWaitlisted,
        targetType: 'event',
        targetId: ev.id,
        title: fits
          ? `Đăng ký thành công: ${ev.title}`
          : `Bạn đang trong danh sách chờ: ${ev.title}`,
        body: fits
          ? null
          : 'Sự kiện đã hết chỗ. Có người hủy, bạn sẽ được đôn lên và nhận thông báo.',
        data: { eventId: ev.id },
      });
    }
    if (fits) {
      const who = invite.userId
        ? (await this.notifications.actorSummary(m, invite.userId)).fullName
        : invite.name || invite.email;
      await this.notifications.create(m, {
        userId: ev.organizerId,
        actorId: invite.userId ?? null,
        type: NotificationTypes.OrganizerEventRegistered,
        targetType: 'event',
        targetId: ev.id,
        title: `${who} đã nhận lời mời tham dự`,
        body: ev.title,
        data: { eventId: ev.id, guestCount: guests, viaInvite: true },
      });
    }
  }

  /** Gửi email mời, ghi lại trạng thái gửi. Trả về true nếu gửi được. */
  private async deliver(
    ev: Event,
    host: string,
    invite: EventInvite,
    token: string,
    message?: string | null,
  ): Promise<boolean> {
    const mail = eventInviteEmail({
      ...this.mailEventFields(ev, host),
      recipientName: invite.name,
      rsvpUrl: `${this.webOrigin}/events/rsvp/${token}`,
      message,
    });
    try {
      await this.mail.send({
        to: invite.email,
        ...mail,
        fromName: `${host} qua Artium`,
      });
      await this.ds.getRepository(EventInvite).update(invite.id, {
        delivery: InviteDelivery.Sent,
        deliveryError: null,
        lastSentAt: new Date(),
      });
      return true;
    } catch (err) {
      this.logger.warn(`Gửi lời mời tới ${invite.email} lỗi: ${String(err)}`);
      await this.ds.getRepository(EventInvite).update(invite.id, {
        delivery: InviteDelivery.Failed,
        deliveryError: String(err).slice(0, 500),
        lastSentAt: new Date(),
      });
      return false;
    }
  }

  private mailEventFields(ev: Event, hostName: string) {
    return {
      hostName,
      title: ev.title,
      location: ev.location,
      startsAt: ev.startsAt,
      endsAt: ev.endsAt,
      timezone: ev.timezone,
    };
  }

  private async hostName(organizerId: string): Promise<string> {
    const people = await this.events.people([organizerId]);
    return this.events.person(organizerId, people).fullName;
  }

  private async accountsByEmail(
    m: EntityManager,
    emails: string[],
  ): Promise<Map<string, { id: string; name: string }>> {
    if (!emails.length) return new Map();
    const rows = await m.query<
      { user_id: string; full_name: string; email: string }[]
    >(
      `SELECT user_id, full_name, email FROM user_summaries WHERE email = ANY($1)`,
      [emails],
    );
    return new Map(
      rows.map((r) => [r.email, { id: r.user_id, name: r.full_name }]),
    );
  }

  private async view(id: string): Promise<InviteView> {
    const row = await this.ds
      .getRepository(EventInvite)
      .findOneOrFail({ where: { id } });
    const people = await this.events.people(row.userId ? [row.userId] : []);
    return this.toView(row, people);
  }

  private toView(
    r: EventInvite,
    people: Awaited<ReturnType<EventsService['people']>>,
  ): InviteView {
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      user: r.userId ? this.events.person(r.userId, people) : null,
      rsvp: r.rsvp,
      delivery: r.delivery,
      deliveryError: r.deliveryError,
      invitedAt: r.invitedAt.toISOString(),
      lastSentAt: r.lastSentAt?.toISOString() ?? null,
      respondedAt: r.respondedAt?.toISOString() ?? null,
    };
  }

  private async invitationView(invite: EventInvite): Promise<InvitationView> {
    let event: EventDetailView;
    try {
      event = await this.events.detail(invite.eventId);
    } catch {
      throw new NotFoundException(EVENT_NOT_FOUND);
    }
    const reg = await this.ds.getRepository(EventRegistration).findOne({
      where: invite.userId
        ? { eventId: invite.eventId, userId: invite.userId }
        : { eventId: invite.eventId, guestEmail: invite.email },
    });
    return {
      event,
      invite: {
        email: invite.email,
        name: invite.name,
        rsvp: invite.rsvp,
        respondedAt: invite.respondedAt?.toISOString() ?? null,
        onArtium: !!invite.userId,
      },
      registration:
        reg && reg.status !== RegistrationStatus.Cancelled
          ? await this.events.registrationView(reg)
          : null,
    };
  }
}
