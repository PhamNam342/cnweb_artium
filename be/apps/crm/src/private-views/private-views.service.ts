import type { AuthUser } from '@app/common';
import {
  BadRequestException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { DataSource, EntityManager } from 'typeorm';
import { CrmLinks } from '../common/links';
import { ContactSource } from '../contacts/contact.entity';
import { CrmMailService } from '../mail/mail.service';
import { privateViewInvite } from '../mail/mail-templates';
import { SegmentsService } from '../segments/segments.service';
import {
  InvitePrivateViewDto,
  SavePrivateViewDto,
  UnlockPrivateViewDto,
} from './dto/private-view.dto';
import {
  PrivateView,
  PrivateViewArtwork,
  PrivateViewInvitee,
  PrivateViewStatus,
} from './private-view.entity';

export interface PrivateViewArtworkView {
  artworkId: string;
  title: string;
  coverImageUrl: string | null;
  price: number | null;
  status: string;
  note: string | null;
  /** Còn mua được qua phòng xem (đang bán + phòng cho phép mua). */
  purchasable: boolean;
}

export interface PrivateViewView {
  id: string;
  title: string;
  description: string | null;
  url: string;
  status: PrivateViewStatus;
  expiresAt: string | null;
  maxViews: number | null;
  viewCount: number;
  showPrices: boolean;
  allowPurchase: boolean;
  hasPassword: boolean;
  artworks: PrivateViewArtworkView[];
  inviteeCount: number;
  viewedInviteeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface InviteeView {
  id: string;
  contactId: string | null;
  email: string;
  fullName: string | null;
  invitedAt: string;
  viewedAt: string | null;
}

export type PublicPrivateView =
  | { locked: true; title: string; sellerName: string }
  | {
      locked: false;
      title: string;
      description: string | null;
      sellerName: string;
      sellerSlug: string | null;
      expiresAt: string | null;
      showPrices: boolean;
      artworks: PrivateViewArtworkView[];
    };

export const PRIVATE_VIEW_NOT_FOUND = 'Không tìm thấy phòng xem riêng';
const LINK_INVALID = 'Link xem riêng không tồn tại hoặc đã bị thu hồi';

/**
 * Phòng xem riêng: nghệ sĩ chọn tác phẩm, đặt hạn / giới hạn lượt / mật khẩu và gửi link bí mật.
 * Link chỉ hiện được vì token tính lại từ HMAC (DB giữ hash). Đổi link = tăng link_version.
 */
@Injectable()
export class PrivateViewsService {
  private readonly logger = new Logger(PrivateViewsService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly links: CrmLinks,
    private readonly mail: CrmMailService,
    private readonly segments: SegmentsService,
  ) {}

  async list(user: AuthUser): Promise<PrivateViewView[]> {
    await this.expireDue(user.id);
    const rows = await this.ds.getRepository(PrivateView).find({
      where: { sellerId: user.id },
      order: { createdAt: 'DESC' },
    });
    return this.views(rows);
  }

  async get(user: AuthUser, id: string): Promise<PrivateViewView> {
    await this.expireDue(user.id);
    const [v] = await this.views([await this.own(this.ds.manager, user, id)]);
    return v;
  }

  async create(
    user: AuthUser,
    dto: SavePrivateViewDto,
  ): Promise<PrivateViewView> {
    const id = await this.ds.transaction(async (m) => {
      const repo = m.getRepository(PrivateView);
      const v = repo.create({
        sellerId: user.id,
        title: dto.title,
        description: dto.description || null,
        // Tạm hash ngẫu nhiên, đổi thành hash token thật ngay khi có id
        accessTokenHash: CrmLinks.sha256(
          `${user.id}.${Date.now()}.${Math.random()}`,
        ),
        linkVersion: 1,
        passwordHash: dto.password ? await argon2.hash(dto.password) : null,
        expiresAt: this.futureDate(dto.expiresAt),
        maxViews: dto.maxViews ?? null,
        showPrices: dto.showPrices ?? true,
        allowPurchase: dto.allowPurchase ?? true,
      });
      await repo.save(v);
      v.accessTokenHash = CrmLinks.sha256(
        this.links.privateViewToken(v.id, v.linkVersion),
      );
      await repo.save(v);
      await this.setArtworks(m, user, v.id, dto);
      return v.id;
    });
    return this.get(user, id);
  }

  async update(
    user: AuthUser,
    id: string,
    dto: SavePrivateViewDto,
  ): Promise<PrivateViewView> {
    await this.ds.transaction(async (m) => {
      const v = await this.own(m, user, id);
      if (v.status === PrivateViewStatus.Revoked) {
        throw new BadRequestException(
          'Phòng xem đã bị thu hồi, không sửa được',
        );
      }
      v.title = dto.title;
      v.description = dto.description || null;
      if (dto.expiresAt !== undefined)
        v.expiresAt = this.futureDate(dto.expiresAt);
      if (dto.maxViews !== undefined) v.maxViews = dto.maxViews;
      if (dto.showPrices !== undefined) v.showPrices = dto.showPrices;
      if (dto.allowPurchase !== undefined) v.allowPurchase = dto.allowPurchase;
      if (dto.password !== undefined) {
        v.passwordHash = dto.password ? await argon2.hash(dto.password) : null;
      }
      // Gia hạn / nới giới hạn lượt xem => mở lại phòng đã hết hạn
      if (v.status === PrivateViewStatus.Expired && !this.isOver(v))
        v.status = PrivateViewStatus.Active;
      await m.getRepository(PrivateView).save(v);
      await this.setArtworks(m, user, v.id, dto);
    });
    return this.get(user, id);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const v = await this.own(this.ds.manager, user, id);
    await this.ds.getRepository(PrivateView).delete({ id: v.id });
  }

  async revoke(user: AuthUser, id: string): Promise<PrivateViewView> {
    const v = await this.own(this.ds.manager, user, id);
    await this.ds
      .getRepository(PrivateView)
      .update({ id: v.id }, { status: PrivateViewStatus.Revoked });
    return this.get(user, id);
  }

  /** Đổi link: link cũ (kể cả đã gửi trong email) hết hiệu lực. */
  async rotate(user: AuthUser, id: string): Promise<PrivateViewView> {
    await this.ds.transaction(async (m) => {
      const v = await this.own(m, user, id);
      v.linkVersion += 1;
      v.accessTokenHash = CrmLinks.sha256(
        this.links.privateViewToken(v.id, v.linkVersion),
      );
      if (v.status === PrivateViewStatus.Revoked)
        v.status = PrivateViewStatus.Active;
      if (v.status === PrivateViewStatus.Expired && !this.isOver(v))
        v.status = PrivateViewStatus.Active;
      await m.getRepository(PrivateView).save(v);
    });
    return this.get(user, id);
  }

  async invitees(user: AuthUser, id: string): Promise<InviteeView[]> {
    const v = await this.own(this.ds.manager, user, id);
    const rows = await this.ds.query<Record<string, unknown>[]>(
      `SELECT i.*, c.full_name FROM private_view_invitees i
         LEFT JOIN contacts c ON c.id = i.contact_id
        WHERE i.private_view_id = $1 ORDER BY i.invited_at DESC, i.email`,
      [v.id],
    );
    return rows.map((r) => this.invitee(r));
  }

  /**
   * Mời theo khách trong danh bạ và / hoặc email nhập tay; gửi email mời (mỗi người 1 link có ?i=).
   * Người đã mời rồi: gửi lại email, không tạo trùng.
   */
  async invite(
    user: AuthUser,
    id: string,
    dto: InvitePrivateViewDto,
  ): Promise<{ invited: number; emailed: number; invitees: InviteeView[] }> {
    const contactIds = [...new Set(dto.contactIds ?? [])];
    const segmentIds = [...new Set(dto.segmentIds ?? [])];
    const emails = [...new Set(dto.emails ?? [])];
    if (
      !contactIds.length &&
      !segmentIds.length &&
      !emails.length &&
      !dto.allContacts
    ) {
      throw new BadRequestException('Chọn người để mời');
    }
    const v = await this.own(this.ds.manager, user, id);
    if (v.status !== PrivateViewStatus.Active) {
      throw new BadRequestException(
        'Phòng xem không còn hoạt động — hãy gia hạn hoặc đổi link trước',
      );
    }

    const targets = await this.ds.transaction(async (m) => {
      if (dto.allContacts) {
        const all = await m.query<{ id: string }[]>(
          `SELECT id FROM contacts WHERE seller_id = $1 AND status = 'active'`,
          [user.id],
        );
        for (const r of all)
          if (!contactIds.includes(r.id)) contactIds.push(r.id);
        if (contactIds.length > 1000) {
          throw new BadRequestException('Mỗi lần mời tối đa 1000 người');
        }
      }
      if (segmentIds.length) {
        const [{ n }] = await m.query<{ n: number }[]>(
          `SELECT COUNT(*)::int AS n FROM segments WHERE seller_id = $1 AND id = ANY($2)`,
          [user.id, segmentIds],
        );
        if (n !== segmentIds.length)
          throw new BadRequestException('Có nhóm khách không tồn tại');
        await this.segments.refreshDynamic(m, user.id, segmentIds);
        const members = await m.query<{ id: string }[]>(
          `SELECT DISTINCT c.id FROM segment_members sm JOIN contacts c ON c.id = sm.contact_id
            WHERE sm.segment_id = ANY($1) AND c.status = 'active'`,
          [segmentIds],
        );
        for (const r of members)
          if (!contactIds.includes(r.id)) contactIds.push(r.id);
        if (contactIds.length > 1000) {
          throw new BadRequestException('Mỗi lần mời tối đa 1000 người');
        }
      }
      const found = contactIds.length
        ? await m.query<{ id: string; email: string }[]>(
            `SELECT id, email FROM contacts WHERE seller_id = $1 AND id = ANY($2)`,
            [user.id, contactIds],
          )
        : [];
      if (found.length !== contactIds.length) {
        throw new BadRequestException('Có khách không thuộc danh bạ của bạn');
      }
      const list = new Map<string, string | null>(
        found.map((c) => [c.email, c.id]),
      );
      for (const email of emails) {
        if (list.has(email)) continue;
        const [c] = await m.query<{ id: string }[]>(
          `SELECT id FROM contacts WHERE seller_id = $1 AND email = $2`,
          [user.id, email],
        );
        if (c) list.set(email, c.id);
        else if (dto.addToContacts !== false) {
          const [n] = await m.query<{ id: string }[]>(
            `INSERT INTO contacts (seller_id, email, source) VALUES ($1, $2, $3) RETURNING id`,
            [user.id, email, ContactSource.Manual],
          );
          list.set(email, n.id);
        } else list.set(email, null);
      }
      const out: { id: string; email: string; name: string | null }[] = [];
      for (const [email, contactId] of list) {
        const [row] = await m.query<{ id: string; name: string | null }[]>(
          `WITH i AS (
             INSERT INTO private_view_invitees (private_view_id, contact_id, email)
             VALUES ($1, $2, $3)
             ON CONFLICT (private_view_id, email) DO UPDATE SET contact_id = COALESCE(private_view_invitees.contact_id, EXCLUDED.contact_id)
             RETURNING id, contact_id)
           SELECT i.id, c.full_name AS name FROM i LEFT JOIN contacts c ON c.id = i.contact_id`,
          [v.id, contactId, email],
        );
        out.push({ id: row.id, email, name: row.name });
      }
      return out;
    });

    let emailed = 0;
    if (dto.sendEmail !== false) {
      const seller = await this.seller(user.id);
      for (const t of targets) {
        const msg = privateViewInvite({
          sellerName: seller.name,
          title: v.title,
          description: v.description,
          url: this.links.privateViewUrl(v.id, v.linkVersion, t.id),
          expiresAt: v.expiresAt,
          hasPassword: !!v.passwordHash,
          recipientName: t.name,
        });
        try {
          await this.mail.send({
            to: t.email,
            fromName: `${seller.name} qua Artium`,
            ...msg,
          });
          emailed++;
        } catch (e) {
          this.logger.warn(
            `Gửi lời mời tới ${t.email} lỗi: ${(e as Error).message}`,
          );
        }
      }
    }
    return {
      invited: targets.length,
      emailed,
      invitees: await this.invitees(user, id),
    };
  }

  /** Xem trước email mời (link mẫu, tên người nhận mẫu) — cho nút "Xem trước email" trong modal mời. */
  async invitePreview(
    user: AuthUser,
    id: string,
  ): Promise<{ subject: string; html: string }> {
    const v = await this.own(this.ds.manager, user, id);
    const seller = await this.seller(user.id);
    const msg = privateViewInvite({
      sellerName: seller.name,
      title: v.title,
      description: v.description,
      url: this.links.privateViewUrl(v.id, v.linkVersion),
      expiresAt: v.expiresAt,
      hasPassword: !!v.passwordHash,
      recipientName: '{Tên khách}',
    });
    return { subject: msg.subject, html: msg.html };
  }

  async removeInvitee(
    user: AuthUser,
    id: string,
    inviteeId: string,
  ): Promise<void> {
    const v = await this.own(this.ds.manager, user, id);
    await this.ds
      .getRepository(PrivateViewInvitee)
      .delete({ id: inviteeId, privateViewId: v.id });
  }

  /* ------------------------------ công khai ------------------------------ */

  /** Mở link: có mật khẩu => trả "locked"; không => trả nội dung và tính 1 lượt xem. */
  async open(token: string, inviteeId?: string): Promise<PublicPrivateView> {
    const v = await this.byToken(token);
    if (v.passwordHash) {
      return {
        locked: true,
        title: v.title,
        sellerName: (await this.seller(v.sellerId)).name,
      };
    }
    return this.content(v, inviteeId);
  }

  async unlock(
    token: string,
    dto: UnlockPrivateViewDto,
    inviteeId?: string,
  ): Promise<PublicPrivateView> {
    const v = await this.byToken(token);
    if (
      v.passwordHash &&
      !(await argon2.verify(v.passwordHash, dto.password))
    ) {
      throw new UnauthorizedException('Mật khẩu không đúng');
    }
    return this.content(v, inviteeId);
  }

  private async content(
    v: PrivateView,
    inviteeId?: string,
  ): Promise<PublicPrivateView> {
    // Tính lượt xem có khóa: lượt cuối cùng được phép vẫn xem được, lượt sau => hết hạn
    const ok = await this.ds.transaction(async (m) => {
      const [row] = await m.query<
        { view_count: number; max_views: number | null }[]
      >(
        `WITH u AS (
           UPDATE private_views SET view_count = view_count + 1
          WHERE id = $1 AND status = 'active' AND (max_views IS NULL OR view_count < max_views)
          RETURNING view_count, max_views)
         SELECT * FROM u`,
        [v.id],
      );
      if (!row) {
        await m.query(
          `UPDATE private_views SET status = 'expired' WHERE id = $1 AND status = 'active'`,
          [v.id],
        );
        return false;
      }
      if (inviteeId) {
        await m.query(
          `UPDATE private_view_invitees SET viewed_at = now()
            WHERE id = $1 AND private_view_id = $2 AND viewed_at IS NULL`,
          [inviteeId, v.id],
        );
      }
      return true;
    });
    if (!ok) throw new GoneException('Phòng xem đã hết lượt xem');
    const seller = await this.seller(v.sellerId);
    const artworks = await this.artworks([v.id], v.allowPurchase);
    return {
      locked: false,
      title: v.title,
      description: v.description,
      sellerName: seller.name,
      sellerSlug: seller.slug,
      expiresAt: v.expiresAt ? v.expiresAt.toISOString() : null,
      showPrices: v.showPrices,
      artworks: (artworks.get(v.id) ?? [])
        // Tác phẩm đã gỡ khỏi công khai không hiện cho khách
        .filter((a) => a.status !== 'archived' && a.status !== 'deleted')
        .map((a) => (v.showPrices ? a : { ...a, price: null })),
    };
  }

  private async byToken(token: string): Promise<PrivateView> {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token))
      throw new NotFoundException(LINK_INVALID);
    const v = await this.ds
      .getRepository(PrivateView)
      .findOne({ where: { accessTokenHash: CrmLinks.sha256(token) } });
    if (!v || v.status === PrivateViewStatus.Revoked)
      throw new NotFoundException(LINK_INVALID);
    if (v.status === PrivateViewStatus.Expired || this.isOver(v)) {
      if (v.status === PrivateViewStatus.Active) {
        await this.ds
          .getRepository(PrivateView)
          .update({ id: v.id }, { status: PrivateViewStatus.Expired });
      }
      throw new GoneException('Phòng xem đã hết hạn');
    }
    return v;
  }

  /* ------------------------------ nội bộ ------------------------------ */

  private isOver(v: PrivateView): boolean {
    return (
      (!!v.expiresAt && new Date(v.expiresAt).getTime() <= Date.now()) ||
      (v.maxViews !== null && v.viewCount >= v.maxViews)
    );
  }

  private futureDate(value: string | null | undefined): Date | null {
    if (!value) return null;
    const d = new Date(value);
    if (d.getTime() <= Date.now())
      throw new BadRequestException('Ngày hết hạn phải ở tương lai');
    return d;
  }

  private async expireDue(sellerId: string): Promise<void> {
    await this.ds.query(
      `UPDATE private_views SET status = 'expired'
        WHERE seller_id = $1 AND status = 'active'
          AND ((expires_at IS NOT NULL AND expires_at <= now()) OR (max_views IS NOT NULL AND view_count >= max_views))`,
      [sellerId],
    );
  }

  /** Chỉ tác phẩm của chính nghệ sĩ, chưa bị gỡ. */
  private async setArtworks(
    m: EntityManager,
    user: AuthUser,
    id: string,
    dto: SavePrivateViewDto,
  ): Promise<void> {
    const ids = dto.artworks.map((a) => a.artworkId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Tác phẩm bị chọn trùng');
    const [{ n }] = await m.query<{ n: number }[]>(
      `SELECT COUNT(*)::int AS n FROM artwork_summaries
        WHERE seller_id = $1 AND artwork_id = ANY($2) AND status NOT IN ('archived', 'deleted')`,
      [user.id, ids],
    );
    if (n !== ids.length)
      throw new BadRequestException(
        'Có tác phẩm không thuộc bạn hoặc đã bị gỡ',
      );
    await m.delete(PrivateViewArtwork, { privateViewId: id });
    await m.insert(
      PrivateViewArtwork,
      dto.artworks.map((a, i) => ({
        privateViewId: id,
        artworkId: a.artworkId,
        displayOrder: i,
        note: a.note || null,
      })),
    );
  }

  private async artworks(
    viewIds: string[],
    allowPurchase: boolean | Map<string, boolean>,
  ): Promise<Map<string, PrivateViewArtworkView[]>> {
    const rows = await this.ds.query<Record<string, unknown>[]>(
      `SELECT pa.private_view_id, pa.note, s.artwork_id, s.title, s.cover_image_url, s.price, s.status
         FROM private_view_artworks pa
         JOIN artwork_summaries s ON s.artwork_id = pa.artwork_id
        WHERE pa.private_view_id = ANY($1)
        ORDER BY pa.display_order`,
      [viewIds],
    );
    const out = new Map<string, PrivateViewArtworkView[]>();
    for (const r of rows) {
      const vid = r.private_view_id as string;
      const allow =
        typeof allowPurchase === 'boolean'
          ? allowPurchase
          : !!allowPurchase.get(vid);
      const list = out.get(vid) ?? [];
      list.push({
        artworkId: r.artwork_id as string,
        title: r.title as string,
        coverImageUrl: r.cover_image_url as string | null,
        price: r.price === null ? null : Number(r.price),
        status: r.status as string,
        note: r.note as string | null,
        purchasable: allow && r.status === 'published',
      });
      out.set(vid, list);
    }
    return out;
  }

  private async views(rows: PrivateView[]): Promise<PrivateViewView[]> {
    if (!rows.length) return [];
    const ids = rows.map((v) => v.id);
    const arts = await this.artworks(
      ids,
      new Map(rows.map((v) => [v.id, v.allowPurchase])),
    );
    const inv = await this.ds.query<
      { id: string; total: number; viewed: number }[]
    >(
      `SELECT private_view_id AS id, COUNT(*)::int AS total, COUNT(viewed_at)::int AS viewed
         FROM private_view_invitees WHERE private_view_id = ANY($1) GROUP BY private_view_id`,
      [ids],
    );
    return rows.map((v) => {
      const i = inv.find((x) => x.id === v.id);
      return {
        id: v.id,
        title: v.title,
        description: v.description,
        url: this.links.privateViewUrl(v.id, v.linkVersion),
        status: v.status,
        expiresAt: v.expiresAt ? new Date(v.expiresAt).toISOString() : null,
        maxViews: v.maxViews,
        viewCount: v.viewCount,
        showPrices: v.showPrices,
        allowPurchase: v.allowPurchase,
        hasPassword: !!v.passwordHash,
        artworks: arts.get(v.id) ?? [],
        inviteeCount: i?.total ?? 0,
        viewedInviteeCount: i?.viewed ?? 0,
        createdAt: new Date(v.createdAt).toISOString(),
        updatedAt: new Date(v.updatedAt).toISOString(),
      };
    });
  }

  private invitee(r: Record<string, unknown>): InviteeView {
    return {
      id: r.id as string,
      contactId: r.contact_id as string | null,
      email: r.email as string,
      fullName: (r.full_name as string | null) ?? null,
      invitedAt: new Date(r.invited_at as string).toISOString(),
      viewedAt: r.viewed_at
        ? new Date(r.viewed_at as string).toISOString()
        : null,
    };
  }

  private async seller(
    sellerId: string,
  ): Promise<{ name: string; slug: string | null }> {
    const [u] = await this.ds.query<
      { full_name: string; seller_slug: string | null }[]
    >(`SELECT full_name, seller_slug FROM user_summaries WHERE user_id = $1`, [
      sellerId,
    ]);
    return {
      name: u?.full_name?.trim() || 'Nghệ sĩ',
      slug: u?.seller_slug ?? null,
    };
  }

  private async own(
    m: EntityManager,
    user: AuthUser,
    id: string,
  ): Promise<PrivateView> {
    const v = await m
      .getRepository(PrivateView)
      .findOne({ where: { id, sellerId: user.id } });
    if (!v) throw new NotFoundException(PRIVATE_VIEW_NOT_FOUND);
    return v;
  }
}
