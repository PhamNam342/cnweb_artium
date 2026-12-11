import type { AuthUser, Page } from '@app/common';
import { EventRegisteredPayload, SocialEvents } from '@app/contracts';
import { OutboxService } from '@app/database';
import { toPage, UserRole } from '@app/common';
import { CloudinaryService, UploadTicket } from '@app/storage';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { NotificationTypes } from '../notifications/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { ArtworkSummary } from '../summaries/artwork-summary.entity';
import { UserSummary } from '../summaries/user-summary.entity';
import {
  EventListQueryDto,
  MyEventsQueryDto,
  MyRegistrationsQueryDto,
  RegisterDto,
  RegistrationsQueryDto,
  SaveEventDto,
  SetEventArtworksDto,
} from './dto/event.dto';
import { EventArtwork } from './entities/event-artwork.entity';
import {
  EventRegistration,
  RegistrationSource,
  RegistrationStatus,
} from './entities/event-registration.entity';
import {
  Event,
  EventLocation,
  EventStatus,
  EventType,
  EventVisibility,
} from './entities/event.entity';
import { EVENT_FOLDER, EVENT_NOT_FOUND } from './event-rules';

export type EventPhase = 'upcoming' | 'ongoing' | 'ended';

export interface EventPerson {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  sellerSlug: string | null;
}

export interface EventSummaryView {
  id: string;
  title: string;
  type: EventType;
  status: EventStatus;
  visibility: EventVisibility;
  /** Tính theo giờ hiện tại: sắp diễn ra / đang diễn ra / đã kết thúc. */
  phase: EventPhase;
  startsAt: string;
  endsAt: string;
  timezone: string;
  location: EventLocation;
  coverImageUrl: string | null;
  capacity: number | null;
  registeredCount: number;
  /** null = không giới hạn chỗ. */
  seatsLeft: number | null;
  waitlistCount: number;
  registrationOpen: boolean;
  registrationDeadline: string | null;
  organizer: EventPerson;
}

export interface EventArtworkView {
  id: string;
  title: string;
  coverImageUrl: string | null;
  isFeatured: boolean;
}

export interface MyRegistrationView {
  id: string;
  status: RegistrationStatus;
  guestCount: number;
  /** Vị trí trong danh sách chờ (1 = được đôn đầu tiên); null nếu không ở danh sách chờ. */
  waitlistPosition: number | null;
  checkedInAt: string | null;
  createdAt: string;
}

export interface EventDetailView extends EventSummaryView {
  description: string | null;
  publishedAt: string | null;
  cancelledAt: string | null;
  artworks: EventArtworkView[];
  myRegistration: MyRegistrationView | null;
  isOrganizer: boolean;
  /** Figma "Guests": Tham dự (lượt đăng ký giữ chỗ) / Có thể (phản hồi lời mời) / Đã mời. */
  guestStats: { going: number; maybe: number; invited: number };
  /** Chỉ người tổ chức thấy: sự kiện đang bị quản trị viên ẩn. */
  moderation: { hiddenAt: string; reason: string | null } | null;
}

export interface RegistrationView {
  id: string;
  user: EventPerson | null;
  guestName: string | null;
  guestEmail: string | null;
  guestCount: number;
  status: RegistrationStatus;
  source: RegistrationSource;
  waitlistPosition: number | null;
  checkedInAt: string | null;
  createdAt: string;
}

export interface RegistrationStats {
  /** Số chỗ đã giữ (cộng cả người đi cùng). */
  seats: number;
  registered: number;
  waitlisted: number;
  cancelled: number;
}

export interface MyRegistrationItem {
  registration: MyRegistrationView;
  event: EventSummaryView;
}

export type EventUploadTicket = UploadTicket;

const FALLBACK_NAME = 'Người dùng Artium';

/** Điều kiện SQL "được hiện công khai" (alias e): không bị ẩn, người tổ chức không bị khóa. */
export const EVENT_VISIBLE_SQL = `e.moderation_hidden_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM user_summaries us_mod WHERE us_mod.user_id = e.organizer_id AND NOT us_mod.is_active)`;

@Injectable()
export class EventsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly cloudinary: CloudinaryService,
    private readonly notifications: NotificationsService,
    private readonly outbox: OutboxService,
  ) {}

  private folder(userId: string): string {
    return this.cloudinary.folderFor(EVENT_FOLDER, userId);
  }

  uploadTicket(user: AuthUser): EventUploadTicket {
    return this.cloudinary.createUploadTicket(this.folder(user.id), 1);
  }

  /* ------------------------------------------------------------------ */
  /* Người tổ chức                                                       */
  /* ------------------------------------------------------------------ */

  async create(user: AuthUser, dto: SaveEventDto): Promise<EventDetailView> {
    const fields = this.fields(dto);
    if (fields.startsAt.getTime() <= Date.now()) {
      throw new BadRequestException('Thời gian bắt đầu phải ở tương lai');
    }
    const coverUrl = dto.cover ? this.coverUrl(user, dto.cover) : null;
    const ev = await this.ds.getRepository(Event).save(
      this.ds.getRepository(Event).create({
        ...fields,
        organizerId: user.id,
        status: EventStatus.Draft,
        coverImageUrl: coverUrl,
      }),
    );
    return this.detail(ev.id, user);
  }

  async update(
    user: AuthUser,
    id: string,
    dto: SaveEventDto,
  ): Promise<EventDetailView> {
    const fields = this.fields(dto);
    const newCover =
      dto.cover === undefined || dto.cover === null
        ? dto.cover
        : this.coverUrl(user, dto.cover);
    const oldCover = await this.ds.transaction(async (m) => {
      const ev = await this.own(m, user, id, true);
      if (ev.status === EventStatus.Cancelled) {
        throw new BadRequestException('Sự kiện đã hủy, không sửa được');
      }
      if (ev.endsAt.getTime() <= Date.now()) {
        throw new BadRequestException('Sự kiện đã kết thúc, không sửa được');
      }
      if (
        fields.startsAt.getTime() !== ev.startsAt.getTime() &&
        fields.startsAt.getTime() <= Date.now()
      ) {
        throw new BadRequestException('Thời gian bắt đầu phải ở tương lai');
      }
      if (fields.capacity !== null && fields.capacity < ev.registeredCount) {
        throw new BadRequestException(
          `Đã có ${ev.registeredCount} chỗ được giữ, không thể giảm số chỗ xuống ${fields.capacity}`,
        );
      }
      const previous = ev.coverImageUrl;
      Object.assign(ev, fields);
      if (newCover !== undefined) ev.coverImageUrl = newCover;
      await m.save(ev);
      await this.promote(m, ev);
      return newCover !== undefined && previous !== newCover ? previous : null;
    });
    await this.destroyCover(oldCover);
    return this.detail(id, user);
  }

  async publish(user: AuthUser, id: string): Promise<EventDetailView> {
    await this.ds.transaction(async (m) => {
      const ev = await this.own(m, user, id, true);
      if (ev.status !== EventStatus.Draft) {
        throw new BadRequestException('Chỉ đăng được sự kiện nháp');
      }
      if (ev.startsAt.getTime() <= Date.now()) {
        throw new BadRequestException(
          'Thời gian bắt đầu đã qua, hãy sửa lại lịch trước khi đăng',
        );
      }
      ev.status = EventStatus.Published;
      ev.publishedAt = new Date();
      await m.save(ev);
      if (ev.visibility === EventVisibility.Public) {
        const organizer = await this.notifications.actorSummary(m, user.id);
        await m.query(
          `INSERT INTO notifications (user_id, actor_id, type, target_type, target_id, title, body, data)
           SELECT f.follower_id, $1, $2, 'event', $3, $4, $5, $6::jsonb
             FROM follows f
            WHERE f.followee_id = $1`,
          [
            user.id,
            NotificationTypes.FollowedArtistEventPublished,
            ev.id,
            `${organizer.fullName} vừa đăng sự kiện mới`,
            ev.title,
            JSON.stringify({ eventId: ev.id }),
          ],
        );
      }
    });
    return this.detail(id, user);
  }

  async cancel(user: AuthUser, id: string): Promise<EventDetailView> {
    await this.ds.transaction(async (m) => {
      const ev = await this.own(m, user, id, true);
      if (ev.status === EventStatus.Cancelled) {
        throw new BadRequestException('Sự kiện đã hủy');
      }
      if (ev.endsAt.getTime() <= Date.now()) {
        throw new BadRequestException('Sự kiện đã kết thúc');
      }
      const wasPublished = ev.status === EventStatus.Published;
      ev.status = EventStatus.Cancelled;
      ev.cancelledAt = new Date();
      await m.save(ev);
      if (wasPublished) {
        await m.query(
          `INSERT INTO notifications (user_id, actor_id, type, target_type, target_id, title, body, data)
           SELECT r.user_id, $1, $2, 'event', $3, $4, NULL, $5::jsonb
             FROM event_registrations r
            WHERE r.event_id = $3
              AND r.user_id IS NOT NULL
              AND r.status IN ('registered', 'waitlisted')`,
          [
            user.id,
            NotificationTypes.EventCancelled,
            ev.id,
            `Sự kiện "${ev.title}" đã bị hủy`,
            JSON.stringify({ eventId: ev.id }),
          ],
        );
      }
    });
    return this.detail(id, user);
  }

  /** Chỉ xóa được bản nháp (chưa ai thấy). Sự kiện đã đăng thì hủy. */
  async remove(user: AuthUser, id: string): Promise<void> {
    const cover = await this.ds.transaction(async (m) => {
      const ev = await this.own(m, user, id, true);
      if (ev.status !== EventStatus.Draft) {
        throw new BadRequestException(
          'Chỉ xóa được sự kiện nháp, sự kiện đã đăng hãy hủy',
        );
      }
      await m.delete(Event, { id: ev.id });
      return ev.coverImageUrl;
    });
    await this.destroyCover(cover);
  }

  /** Thay toàn bộ danh sách tác phẩm trưng bày (thứ tự = thứ tự gửi lên). */
  async setArtworks(
    user: AuthUser,
    id: string,
    dto: SetEventArtworksDto,
  ): Promise<EventDetailView> {
    const ids = dto.items.map((i) => i.artworkId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Tác phẩm bị trùng trong danh sách');
    }
    await this.ds.transaction(async (m) => {
      const ev = await this.own(m, user, id, true);
      if (ev.status === EventStatus.Cancelled) {
        throw new BadRequestException('Sự kiện đã hủy');
      }
      if (ids.length) {
        const owned = await m.find(ArtworkSummary, {
          where: { artworkId: In(ids), sellerId: user.id, isPublic: true },
          select: { artworkId: true },
        });
        if (owned.length !== ids.length) {
          throw new BadRequestException(
            'Chỉ gắn được tác phẩm đang công khai của bạn',
          );
        }
      }
      await m.delete(EventArtwork, { eventId: ev.id });
      if (dto.items.length) {
        await m.insert(
          EventArtwork,
          dto.items.map((i, idx) => ({
            eventId: ev.id,
            artworkId: i.artworkId,
            displayOrder: idx,
            isFeatured: i.isFeatured ?? false,
          })),
        );
      }
    });
    return this.detail(id, user);
  }

  async listMine(
    user: AuthUser,
    q: MyEventsQueryDto,
  ): Promise<Page<EventSummaryView> & { counts: Record<EventStatus, number> }> {
    const repo = this.ds.getRepository(Event);
    const [rows, total] = await repo.findAndCount({
      where: {
        organizerId: user.id,
        ...(q.status ? { status: q.status } : {}),
      },
      order: { startsAt: 'DESC', id: 'DESC' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    });
    const countRows = await this.ds.query<{ status: EventStatus; n: number }[]>(
      `SELECT status, COUNT(*)::int AS n FROM events WHERE organizer_id = $1 GROUP BY status`,
      [user.id],
    );
    return {
      ...toPage(await this.summaries(rows, () => true), total, q),
      counts: Object.fromEntries(
        Object.values(EventStatus).map((s) => [
          s,
          countRows.find((r) => r.status === s)?.n ?? 0,
        ]),
      ) as Record<EventStatus, number>,
    };
  }

  async registrations(
    user: AuthUser,
    id: string,
    q: RegistrationsQueryDto,
  ): Promise<Page<RegistrationView> & { stats: RegistrationStats }> {
    const ev = await this.own(this.ds.manager, user, id);
    const repo = this.ds.getRepository(EventRegistration);
    const qb = repo
      .createQueryBuilder('r')
      .where('r.event_id = :id', { id: ev.id })
      .orderBy(
        `CASE r.status WHEN 'registered' THEN 0 WHEN 'waitlisted' THEN 1 ELSE 2 END`,
      )
      .addOrderBy('r.created_at', 'ASC')
      .addOrderBy('r.id', 'ASC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    if (q.status) qb.andWhere('r.status = :status', { status: q.status });
    const [rows, total] = await qb.getManyAndCount();

    const waitIds = (
      await repo.find({
        where: { eventId: ev.id, status: RegistrationStatus.Waitlisted },
        order: { createdAt: 'ASC', id: 'ASC' },
        select: { id: true },
      })
    ).map((r) => r.id);
    const people = await this.people(
      rows.map((r) => r.userId).filter((u): u is string => !!u),
    );
    const statRows = await this.ds.query<
      { status: RegistrationStatus; n: number }[]
    >(
      `SELECT status, COUNT(*)::int AS n FROM event_registrations WHERE event_id = $1 GROUP BY status`,
      [ev.id],
    );
    const stat = (s: RegistrationStatus) =>
      statRows.find((r) => r.status === s)?.n ?? 0;

    return {
      ...toPage(
        rows.map((r) => ({
          id: r.id,
          user: r.userId ? this.person(r.userId, people) : null,
          guestName: r.guestName,
          guestEmail: r.guestEmail,
          guestCount: r.guestCount,
          status: r.status,
          source: r.source,
          waitlistPosition:
            r.status === RegistrationStatus.Waitlisted
              ? waitIds.indexOf(r.id) + 1
              : null,
          checkedInAt: r.checkedInAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
        })),
        total,
        q,
      ),
      stats: {
        seats: ev.registeredCount,
        registered: stat(RegistrationStatus.Registered),
        waitlisted: stat(RegistrationStatus.Waitlisted),
        cancelled: stat(RegistrationStatus.Cancelled),
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* Công khai / người tham dự                                           */
  /* ------------------------------------------------------------------ */

  async list(q: EventListQueryDto): Promise<Page<EventSummaryView>> {
    const qb = this.ds
      .getRepository(Event)
      .createQueryBuilder('e')
      .where('e.status = :status', { status: EventStatus.Published })
      .andWhere('e.visibility = :vis', { vis: EventVisibility.Public })
      .andWhere(EVENT_VISIBLE_SQL)
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    if (q.when === 'past') {
      qb.andWhere('e.ends_at < now()')
        .orderBy('e.starts_at', 'DESC')
        .addOrderBy('e.id', 'DESC');
    } else {
      qb.andWhere('e.ends_at >= now()')
        .orderBy('e.starts_at', 'ASC')
        .addOrderBy('e.id', 'ASC');
    }
    if (q.type) qb.andWhere('e.type = :type', { type: q.type });
    if (q.organizerId) {
      qb.andWhere('e.organizer_id = :org', { org: q.organizerId });
    }
    if (q.q) {
      qb.andWhere('e.title ILIKE :q', {
        q: `%${q.q.replace(/[\\%_]/g, '\\$&')}%`,
      });
    }
    const [rows, total] = await qb.getManyAndCount();
    return toPage(await this.summaries(rows), total, q);
  }

  /**
   * Chi tiết sự kiện. Bản nháp chỉ người tổ chức xem được (người khác: 404).
   * Sự kiện "chỉ người có link" vẫn mở cho ai có link.
   */
  async detail(id: string, viewer?: AuthUser): Promise<EventDetailView> {
    const ev = await this.ds.getRepository(Event).findOne({ where: { id } });
    const isOrganizer = !!viewer && ev?.organizerId === viewer.id;
    if (!ev || (ev.status === EventStatus.Draft && !isOrganizer)) {
      throw new NotFoundException(EVENT_NOT_FOUND);
    }
    if (
      !isOrganizer &&
      viewer?.role !== UserRole.Admin &&
      !(await this.isVisible(ev))
    ) {
      throw new NotFoundException(EVENT_NOT_FOUND);
    }
    const artRows = await this.ds.query<
      {
        artwork_id: string;
        title: string;
        cover_image_url: string | null;
        is_featured: boolean;
      }[]
    >(
      `SELECT ea.artwork_id, s.title, s.cover_image_url, ea.is_featured
         FROM event_artworks ea
         JOIN artwork_summaries s ON s.artwork_id = ea.artwork_id AND s.is_public
        WHERE ea.event_id = $1
        ORDER BY ea.display_order, ea.artwork_id`,
      [ev.id],
    );
    let myRegistration: MyRegistrationView | null = null;
    if (viewer) {
      const reg = await this.ds.getRepository(EventRegistration).findOne({
        where: { eventId: ev.id, userId: viewer.id },
      });
      if (reg && reg.status !== RegistrationStatus.Cancelled) {
        myRegistration = await this.myView(this.ds.manager, reg);
      }
    }
    const [summary] = await this.summaries(
      [ev],
      () =>
        isOrganizer || myRegistration?.status === RegistrationStatus.Registered,
    );
    const [stats] = await this.ds.query<
      { going: number; maybe: number; invited: number }[]
    >(
      `SELECT
         (SELECT count(*)::int FROM event_registrations
           WHERE event_id = $1 AND status = 'registered') AS going,
         (SELECT count(*)::int FROM event_invites
           WHERE event_id = $1 AND rsvp = 'maybe') AS maybe,
         (SELECT count(*)::int FROM event_invites WHERE event_id = $1) AS invited`,
      [ev.id],
    );
    return {
      ...summary,
      description: ev.description,
      publishedAt: ev.publishedAt?.toISOString() ?? null,
      cancelledAt: ev.cancelledAt?.toISOString() ?? null,
      artworks: artRows.map((a) => ({
        id: a.artwork_id,
        title: a.title,
        coverImageUrl: a.cover_image_url,
        isFeatured: a.is_featured,
      })),
      myRegistration,
      isOrganizer,
      guestStats: stats,
      moderation:
        isOrganizer && ev.moderationHiddenAt
          ? {
              hiddenAt: ev.moderationHiddenAt.toISOString(),
              reason: ev.moderationReason,
            }
          : null,
    };
  }

  /**
   * Đăng ký tham dự. Khóa dòng sự kiện để hai người đăng ký cùng lúc không vượt số chỗ.
   * Còn chỗ => 'registered'; hết chỗ => 'waitlisted'. Đã hủy trước đó => dùng lại dòng cũ, xếp cuối hàng chờ.
   */
  async register(
    user: AuthUser,
    id: string,
    dto: RegisterDto,
  ): Promise<EventDetailView> {
    const guests = dto.guestCount ?? 1;
    await this.ds.transaction(async (m) => {
      const ev = await this.visibleForUpdate(m, id);
      if (ev.organizerId === user.id) {
        throw new BadRequestException(
          'Bạn là người tổ chức, không cần đăng ký',
        );
      }
      this.assertOpen(ev);
      const repo = m.getRepository(EventRegistration);
      const existing = await repo.findOne({
        where: { eventId: ev.id, userId: user.id },
      });
      if (existing && existing.status !== RegistrationStatus.Cancelled) {
        throw new ConflictException('Bạn đã đăng ký sự kiện này');
      }
      const fits =
        ev.capacity === null || ev.registeredCount + guests <= ev.capacity;
      const status = fits
        ? RegistrationStatus.Registered
        : RegistrationStatus.Waitlisted;
      if (existing) {
        await repo.update(existing.id, {
          status,
          guestCount: guests,
          source: RegistrationSource.Online,
          checkedInAt: null,
          checkedInBy: null,
          createdAt: new Date(),
        });
      } else {
        await repo.insert({
          eventId: ev.id,
          userId: user.id,
          guestCount: guests,
          status,
          source: RegistrationSource.Online,
        });
      }
      if (fits) {
        ev.registeredCount += guests;
        await m.save(ev);
      }
      // CRM: thêm người đăng ký vào danh bạ của người tổ chức
      await this.outbox.enqueue(m, {
        aggregateType: 'Event',
        aggregateId: ev.id,
        type: SocialEvents.EventRegistered,
        payload: {
          eventId: ev.id,
          eventTitle: ev.title,
          organizerId: ev.organizerId,
          userId: user.id,
          status: fits ? 'registered' : 'waitlisted',
        } satisfies EventRegisteredPayload,
      });

      await this.notifications.create(m, {
        userId: user.id,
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
      if (fits) {
        const me = await this.notifications.actorSummary(m, user.id);
        await this.notifications.create(m, {
          userId: ev.organizerId,
          actorId: user.id,
          type: NotificationTypes.OrganizerEventRegistered,
          targetType: 'event',
          targetId: ev.id,
          title: `${me.fullName} đã đăng ký tham dự`,
          body: ev.title,
          data: { eventId: ev.id, guestCount: guests },
        });
      }
    });
    return this.detail(id, user);
  }

  /** Hủy đăng ký của tôi. Nhả chỗ => đôn người trong danh sách chờ. */
  async unregister(user: AuthUser, id: string): Promise<EventDetailView> {
    await this.ds.transaction(async (m) => {
      const ev = await this.visibleForUpdate(m, id);
      const reg = await m.getRepository(EventRegistration).findOne({
        where: { eventId: ev.id, userId: user.id },
      });
      if (!reg || reg.status === RegistrationStatus.Cancelled) {
        throw new NotFoundException('Bạn chưa đăng ký sự kiện này');
      }
      if (ev.startsAt.getTime() <= Date.now()) {
        throw new BadRequestException(
          'Sự kiện đã bắt đầu, không hủy đăng ký được',
        );
      }
      const heldSeat = reg.status === RegistrationStatus.Registered;
      await m
        .getRepository(EventRegistration)
        .update(reg.id, { status: RegistrationStatus.Cancelled });
      if (heldSeat) {
        ev.registeredCount -= reg.guestCount;
        await m.save(ev);
        await this.promote(m, ev);
      }
    });
    return this.detail(id, user);
  }

  async myRegistrations(
    user: AuthUser,
    q: MyRegistrationsQueryDto,
  ): Promise<Page<MyRegistrationItem>> {
    const qb = this.ds
      .getRepository(EventRegistration)
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.event', 'e')
      .where('r.user_id = :uid', { uid: user.id })
      .andWhere('r.status <> :cancelled', {
        cancelled: RegistrationStatus.Cancelled,
      })
      .andWhere('e.status <> :draft', { draft: EventStatus.Draft })
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize);
    // Phân trang có join: orderBy phải dùng tên thuộc tính (e.startsAt), không dùng tên cột
    if (q.when === 'past') {
      qb.andWhere('e.ends_at < now()').orderBy('e.startsAt', 'DESC');
    } else {
      qb.andWhere('e.ends_at >= now()').orderBy('e.startsAt', 'ASC');
    }
    qb.addOrderBy('r.id', 'ASC');
    const [rows, total] = await qb.getManyAndCount();
    const events = await this.summaries(
      rows.map((r) => r.event!),
      (e) =>
        rows.find((r) => r.eventId === e.id)?.status ===
        RegistrationStatus.Registered,
    );
    const items: MyRegistrationItem[] = [];
    for (const [i, r] of rows.entries()) {
      items.push({
        registration: await this.myView(this.ds.manager, r),
        event: events[i],
      });
    }
    return toPage(items, total, q);
  }

  /* ------------------------------------------------------------------ */
  /* Nội bộ                                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Đôn người trong danh sách chờ theo thứ tự đăng ký, ai vừa đủ chỗ thì vào
   * (người cần nhiều chỗ chưa vừa không chặn người sau cần ít chỗ hơn).
   */
  /** @internal dùng chung với EventInvitesService. */
  async promote(m: EntityManager, ev: Event): Promise<EventRegistration[]> {
    if (ev.status !== EventStatus.Published) return [];
    const waiting = await m.getRepository(EventRegistration).find({
      where: { eventId: ev.id, status: RegistrationStatus.Waitlisted },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const promoted: EventRegistration[] = [];
    for (const w of waiting) {
      if (
        ev.capacity !== null &&
        ev.registeredCount + w.guestCount > ev.capacity
      ) {
        continue;
      }
      ev.registeredCount += w.guestCount;
      await m
        .getRepository(EventRegistration)
        .update(w.id, { status: RegistrationStatus.Registered });
      promoted.push(w);
      if (w.userId) {
        await this.notifications.create(m, {
          userId: w.userId,
          actorId: ev.organizerId,
          type: NotificationTypes.EventPromoted,
          targetType: 'event',
          targetId: ev.id,
          title: `Bạn đã có chỗ tại "${ev.title}"`,
          body: 'Có người hủy đăng ký nên bạn được chuyển từ danh sách chờ sang danh sách tham dự.',
          data: { eventId: ev.id },
        });
      }
    }
    if (promoted.length) await m.save(ev);
    return promoted;
  }

  /** @internal dùng chung với EventInvitesService. */
  assertOpen(ev: Event): void {
    if (ev.status === EventStatus.Cancelled) {
      throw new BadRequestException('Sự kiện đã bị hủy');
    }
    const deadline = ev.registrationDeadline ?? ev.endsAt;
    if (deadline.getTime() <= Date.now()) {
      throw new BadRequestException('Đã hết hạn đăng ký');
    }
  }

  /** Sự kiện đã đăng (hoặc đã hủy), khóa dòng để đổi số chỗ. Bản nháp => 404. */
  /** @internal dùng chung với EventInvitesService. */
  async visibleForUpdate(m: EntityManager, id: string): Promise<Event> {
    const ev = await m.getRepository(Event).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!ev || ev.status === EventStatus.Draft || !(await this.isVisible(ev))) {
      throw new NotFoundException(EVENT_NOT_FOUND);
    }
    return ev;
  }

  /** Không bị quản trị viên ẩn và người tổ chức không bị khóa. */
  async isVisible(ev: Event): Promise<boolean> {
    if (ev.moderationHiddenAt) return false;
    const [row] = await this.ds.query<{ inactive: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM user_summaries WHERE user_id = $1 AND NOT is_active) AS inactive`,
      [ev.organizerId],
    );
    return !row?.inactive;
  }

  /** Sự kiện của chính người gọi; của người khác => 404 (không lộ là có tồn tại). */
  /** @internal dùng chung với EventInvitesService. */
  async own(
    m: EntityManager,
    user: AuthUser,
    id: string,
    lock = false,
  ): Promise<Event> {
    const ev = await m.getRepository(Event).findOne({
      where: { id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!ev || ev.organizerId !== user.id) {
      throw new NotFoundException(EVENT_NOT_FOUND);
    }
    return ev;
  }

  private fields(dto: SaveEventDto) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException(
        'Thời gian kết thúc phải sau thời gian bắt đầu',
      );
    }
    const deadline = dto.registrationDeadline
      ? new Date(dto.registrationDeadline)
      : null;
    if (deadline && deadline.getTime() > endsAt.getTime()) {
      throw new BadRequestException(
        'Hạn đăng ký không được sau khi sự kiện kết thúc',
      );
    }
    const loc = dto.location;
    if (dto.type === EventType.Online && loc.mode !== 'online') {
      throw new BadRequestException('Sự kiện online phải có hình thức online');
    }
    if (loc.mode === 'online' && !loc.url) {
      throw new BadRequestException('Nhập link tham gia cho sự kiện online');
    }
    if (loc.mode === 'offline' && !loc.venue && !loc.address) {
      throw new BadRequestException('Nhập tên địa điểm hoặc địa chỉ');
    }
    const location: EventLocation =
      loc.mode === 'online'
        ? { mode: 'online', url: loc.url ?? null }
        : {
            mode: 'offline',
            venue: loc.venue ?? null,
            address: loc.address ?? null,
          };
    return {
      title: dto.title,
      description: dto.description ?? null,
      type: dto.type,
      visibility: dto.visibility ?? EventVisibility.Public,
      startsAt,
      endsAt,
      timezone: dto.timezone ?? 'Asia/Ho_Chi_Minh',
      location,
      capacity: dto.capacity ?? null,
      registrationDeadline: deadline,
    };
  }

  private coverUrl(
    user: AuthUser,
    cover: NonNullable<SaveEventDto['cover']>,
  ): string {
    if (!cover.publicId.startsWith(`${this.folder(user.id)}/`)) {
      throw new BadRequestException('Ảnh bìa không thuộc tài khoản của bạn');
    }
    if (
      !this.cloudinary.verifyUploadResult(
        cover.publicId,
        cover.version,
        cover.signature,
      )
    ) {
      throw new BadRequestException('Chữ ký ảnh bìa không hợp lệ');
    }
    return this.cloudinary.imageUrl(cover.publicId, cover.version, 'full');
  }

  private async destroyCover(url: string | null): Promise<void> {
    const publicId = this.cloudinary.publicIdFromUrl(url);
    if (publicId) await this.cloudinary.destroy([publicId], 'image');
  }

  /** @internal Trạng thái đăng ký (dùng cho trang phản hồi lời mời). */
  registrationView(reg: EventRegistration): Promise<MyRegistrationView> {
    return this.myView(this.ds.manager, reg);
  }

  private async myView(
    m: EntityManager,
    r: EventRegistration,
  ): Promise<MyRegistrationView> {
    let waitlistPosition: number | null = null;
    if (r.status === RegistrationStatus.Waitlisted) {
      const [row] = await m.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM event_registrations
          WHERE event_id = $1 AND status = 'waitlisted'
            AND (created_at, id) < ($2, $3)`,
        [r.eventId, r.createdAt, r.id],
      );
      waitlistPosition = row.n + 1;
    }
    return {
      id: r.id,
      status: r.status,
      guestCount: r.guestCount,
      waitlistPosition,
      checkedInAt: r.checkedInAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  /**
   * reveal(e) = true => trả cả link tham gia (sự kiện online). Mặc định ẩn:
   * chỉ người tổ chức và người đã có chỗ mới thấy link.
   */
  private async summaries(
    rows: Event[],
    reveal: (e: Event) => boolean = () => false,
  ): Promise<EventSummaryView[]> {
    if (!rows.length) return [];
    const people = await this.people([
      ...new Set(rows.map((e) => e.organizerId)),
    ]);
    const waitRows = await this.ds.query<{ event_id: string; n: number }[]>(
      `SELECT event_id, COUNT(*)::int AS n FROM event_registrations
        WHERE event_id = ANY($1) AND status = 'waitlisted'
        GROUP BY event_id`,
      [rows.map((e) => e.id)],
    );
    const now = Date.now();
    return rows.map((e) => {
      const phase: EventPhase =
        now < e.startsAt.getTime()
          ? 'upcoming'
          : now <= e.endsAt.getTime()
            ? 'ongoing'
            : 'ended';
      const deadline = e.registrationDeadline ?? e.endsAt;
      return {
        id: e.id,
        title: e.title,
        type: e.type,
        status: e.status,
        visibility: e.visibility,
        phase,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        timezone: e.timezone,
        location:
          e.location.mode === 'online' && !reveal(e)
            ? { mode: 'online', url: null }
            : e.location,
        coverImageUrl: e.coverImageUrl,
        capacity: e.capacity,
        registeredCount: e.registeredCount,
        seatsLeft:
          e.capacity === null
            ? null
            : Math.max(0, e.capacity - e.registeredCount),
        waitlistCount: waitRows.find((w) => w.event_id === e.id)?.n ?? 0,
        registrationOpen:
          e.status === EventStatus.Published && now < deadline.getTime(),
        registrationDeadline: e.registrationDeadline?.toISOString() ?? null,
        organizer: this.person(e.organizerId, people),
      };
    });
  }

  /** @internal dùng chung với EventInvitesService. */
  async people(ids: string[]): Promise<Map<string, UserSummary>> {
    if (!ids.length) return new Map();
    const rows = await this.ds
      .getRepository(UserSummary)
      .find({ where: { userId: In([...new Set(ids)]) } });
    return new Map(rows.map((u) => [u.userId, u]));
  }

  /** @internal dùng chung với EventInvitesService. */
  person(id: string, people: Map<string, UserSummary>): EventPerson {
    const u = people.get(id);
    return {
      id,
      fullName: u?.fullName?.trim() || FALLBACK_NAME,
      avatarUrl: u?.avatarUrl ?? null,
      sellerSlug: u?.sellerSlug ?? null,
    };
  }
}
