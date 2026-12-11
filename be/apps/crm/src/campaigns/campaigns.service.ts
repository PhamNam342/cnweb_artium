import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { CrmLinks } from '../common/links';
import { CrmMailService } from '../mail/mail.service';
import {
  emailLayout,
  escapeHtml,
  htmlToText,
  textToHtml,
  trackLinks,
} from '../mail/mail-templates';
import { Segment } from '../segments/segment.entity';
import { SegmentsService } from '../segments/segments.service';
import {
  CampaignSegment,
  CampaignStatus,
  EmailCampaign,
  RecipientStatus,
} from './campaign.entity';
import {
  CampaignListQueryDto,
  RecipientListQueryDto,
  SaveCampaignDto,
  ScheduleCampaignDto,
} from './dto/campaign.dto';

export interface CampaignView {
  id: string;
  name: string;
  subject: string;
  /** Nội dung chữ để sửa lại (dựng ngược từ HTML). */
  body: string;
  bodyHtml: string;
  status: CampaignStatus;
  scheduledAt: string | null;
  sentAt: string | null;
  segments: { id: string; name: string; memberCount: number }[];
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  pendingCount: number;
  openedCount: number;
  clickedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipientView {
  id: string;
  contactId: string;
  email: string;
  fullName: string | null;
  status: RecipientStatus;
  sentAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  error: string | null;
}

export const CAMPAIGN_NOT_FOUND = 'Không tìm thấy chiến dịch';

/** SQL chọn người nhận: khách active của nghệ sĩ, thuộc 1 trong các nhóm (không chọn nhóm = tất cả). */
function audienceSql(segmentParam: string | null): string {
  return `SELECT c.id, c.email FROM contacts c
           WHERE c.seller_id = $1 AND c.status = 'active'
           ${segmentParam ? `AND EXISTS (SELECT 1 FROM segment_members sm WHERE sm.contact_id = c.id AND sm.segment_id = ANY(${segmentParam}))` : ''}`;
}

/**
 * Chiến dịch email: nháp → hẹn giờ / gửi ngay (scheduled) → job gửi (sending) → đã gửi (sent).
 * Hủy được khi đang hẹn giờ hoặc đang gửi (phần chưa gửi giữ nguyên "pending").
 */
@Injectable()
export class CampaignsService {
  private readonly maxRecipients: number;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly segments: SegmentsService,
    private readonly mail: CrmMailService,
    private readonly links: CrmLinks,
    config: ConfigService,
  ) {
    this.maxRecipients = Number(config.get('CAMPAIGN_MAX_RECIPIENTS', 5000));
  }

  async list(
    user: AuthUser,
    q: CampaignListQueryDto,
  ): Promise<Page<CampaignView> & { counts: Record<CampaignStatus, number> }> {
    const [rows, total] = await this.ds
      .getRepository(EmailCampaign)
      .findAndCount({
        where: { sellerId: user.id, ...(q.status ? { status: q.status } : {}) },
        order: { updatedAt: 'DESC', id: 'DESC' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      });
    const countRows = await this.ds.query<
      { status: CampaignStatus; n: number }[]
    >(
      `SELECT status, COUNT(*)::int AS n FROM email_campaigns WHERE seller_id = $1 GROUP BY status`,
      [user.id],
    );
    return {
      ...toPage(await this.views(rows), total, q),
      counts: Object.fromEntries(
        Object.values(CampaignStatus).map((s) => [
          s,
          countRows.find((r) => r.status === s)?.n ?? 0,
        ]),
      ) as Record<CampaignStatus, number>,
    };
  }

  async get(user: AuthUser, id: string): Promise<CampaignView> {
    const [v] = await this.views([await this.own(this.ds.manager, user, id)]);
    return v;
  }

  async create(user: AuthUser, dto: SaveCampaignDto): Promise<CampaignView> {
    const id = await this.ds.transaction(async (m) => {
      await this.checkSegments(m, user, dto.segmentIds);
      const c = await m.getRepository(EmailCampaign).save(
        m.getRepository(EmailCampaign).create({
          sellerId: user.id,
          name: dto.name,
          subject: dto.subject,
          bodyHtml: textToHtml(dto.body),
        }),
      );
      await this.setSegments(m, c.id, dto.segmentIds);
      return c.id;
    });
    return this.get(user, id);
  }

  async update(
    user: AuthUser,
    id: string,
    dto: SaveCampaignDto,
  ): Promise<CampaignView> {
    await this.ds.transaction(async (m) => {
      const c = await this.own(m, user, id, true);
      if (c.status !== CampaignStatus.Draft) {
        throw new BadRequestException('Chỉ sửa được chiến dịch nháp');
      }
      await this.checkSegments(m, user, dto.segmentIds);
      c.name = dto.name;
      c.subject = dto.subject;
      c.bodyHtml = textToHtml(dto.body);
      await m.getRepository(EmailCampaign).save(c);
      await this.setSegments(m, c.id, dto.segmentIds);
    });
    return this.get(user, id);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const c = await this.own(this.ds.manager, user, id);
    if (![CampaignStatus.Draft, CampaignStatus.Cancelled].includes(c.status)) {
      throw new BadRequestException('Chỉ xóa được chiến dịch nháp hoặc đã hủy');
    }
    await this.ds.getRepository(EmailCampaign).delete({ id: c.id });
  }

  /** Nhân bản thành nháp mới (gửi lại cho nhóm khác, sửa nội dung...). */
  async duplicate(user: AuthUser, id: string): Promise<CampaignView> {
    const src = await this.own(this.ds.manager, user, id);
    const segs = await this.ds
      .getRepository(CampaignSegment)
      .find({ where: { campaignId: id } });
    return this.create(user, {
      name: `${src.name} (bản sao)`.slice(0, 255),
      subject: src.subject,
      body: htmlToText(src.bodyHtml),
      segmentIds: segs.map((s) => s.segmentId),
    });
  }

  /** Số người sẽ nhận nếu gửi bây giờ (tính lại nhóm động). */
  async audience(
    user: AuthUser,
    segmentIds: string[],
  ): Promise<{ count: number }> {
    return this.ds.transaction(async (m) => {
      await this.checkSegments(m, user, segmentIds);
      await this.segments.refreshDynamic(m, user.id, segmentIds);
      const [{ count }] = await m.query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM (${audienceSql(segmentIds.length ? '$2' : null)}) a`,
        segmentIds.length ? [user.id, segmentIds] : [user.id],
      );
      return { count };
    });
  }

  /** Gửi thử tới email tài khoản của chính nghệ sĩ (không tính thống kê, không theo dõi). */
  async sendTest(user: AuthUser, id: string): Promise<{ to: string }> {
    const c = await this.own(this.ds.manager, user, id);
    const me = await this.seller(this.ds.manager, user.id);
    if (!me.email)
      throw new BadRequestException('Chưa có email tài khoản để gửi thử');
    await this.mail.send({
      to: me.email,
      fromName: `${me.name} qua Artium`,
      subject: `[Gửi thử] ${c.subject}`,
      html: emailLayout({
        sellerName: me.name,
        bodyHtml: c.bodyHtml,
        footerHtml:
          'Đây là email gửi thử — người nhận thật sẽ thấy thêm link hủy đăng ký ở đây.',
      }),
      text: htmlToText(c.bodyHtml),
    });
    return { to: me.email };
  }

  /** Hẹn giờ (hoặc gửi ngay): kiểm tra có người nhận, job sẽ chốt danh sách và gửi. */
  async schedule(
    user: AuthUser,
    id: string,
    dto: ScheduleCampaignDto,
  ): Promise<CampaignView> {
    const at = dto.scheduledAt ? new Date(dto.scheduledAt) : new Date();
    if (dto.scheduledAt && at.getTime() < Date.now() - 60_000) {
      throw new BadRequestException('Thời gian hẹn gửi đã qua');
    }
    await this.ds.transaction(async (m) => {
      const c = await this.own(m, user, id, true);
      if (c.status !== CampaignStatus.Draft) {
        throw new BadRequestException(
          'Chiến dịch này đã được gửi hoặc hẹn giờ',
        );
      }
      const segs = await m
        .getRepository(CampaignSegment)
        .find({ where: { campaignId: id } });
      const ids = segs.map((s) => s.segmentId);
      await this.segments.refreshDynamic(m, user.id, ids);
      const [{ count }] = await m.query<{ count: number }[]>(
        `SELECT COUNT(*)::int AS count FROM (${audienceSql(ids.length ? '$2' : null)}) a`,
        ids.length ? [user.id, ids] : [user.id],
      );
      if (count === 0)
        throw new BadRequestException(
          'Chưa có người nhận (khách đang nhận email)',
        );
      if (count > this.maxRecipients) {
        throw new BadRequestException(
          `Mỗi chiến dịch tối đa ${this.maxRecipients} người nhận`,
        );
      }
      c.status = CampaignStatus.Scheduled;
      c.scheduledAt = at;
      await m.getRepository(EmailCampaign).save(c);
    });
    return this.get(user, id);
  }

  async cancel(user: AuthUser, id: string): Promise<CampaignView> {
    await this.ds.transaction(async (m) => {
      const c = await this.own(m, user, id, true);
      if (
        ![CampaignStatus.Scheduled, CampaignStatus.Sending].includes(c.status)
      ) {
        throw new BadRequestException(
          'Chỉ hủy được chiến dịch đang hẹn giờ hoặc đang gửi',
        );
      }
      c.status = CampaignStatus.Cancelled;
      await m.getRepository(EmailCampaign).save(c);
    });
    return this.get(user, id);
  }

  /** Đưa về nháp để sửa (chỉ khi đang hẹn giờ, chưa gửi email nào). */
  async unschedule(user: AuthUser, id: string): Promise<CampaignView> {
    await this.ds.transaction(async (m) => {
      const c = await this.own(m, user, id, true);
      if (c.status !== CampaignStatus.Scheduled) {
        throw new BadRequestException(
          'Chỉ đưa về nháp được chiến dịch đang hẹn giờ',
        );
      }
      c.status = CampaignStatus.Draft;
      c.scheduledAt = null;
      await m.getRepository(EmailCampaign).save(c);
    });
    return this.get(user, id);
  }

  async recipients(
    user: AuthUser,
    id: string,
    q: RecipientListQueryDto,
  ): Promise<Page<RecipientView>> {
    const c = await this.own(this.ds.manager, user, id);
    const params: unknown[] = [c.id];
    let where = 'r.campaign_id = $1';
    if (q.status) {
      params.push(q.status);
      where += ' AND r.status = $2';
    }
    const [{ total }] = await this.ds.query<{ total: number }[]>(
      `SELECT COUNT(*)::int AS total FROM campaign_recipients r WHERE ${where}`,
      params,
    );
    const rows = await this.ds.query<Record<string, unknown>[]>(
      `SELECT r.*, c.full_name FROM campaign_recipients r
         JOIN contacts c ON c.id = r.contact_id
        WHERE ${where}
        ORDER BY r.clicked_at DESC NULLS LAST, r.opened_at DESC NULLS LAST, r.email
        LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
      params,
    );
    const iso = (v: unknown) =>
      v ? new Date(v as string).toISOString() : null;
    return toPage(
      rows.map((r) => ({
        id: r.id as string,
        contactId: r.contact_id as string,
        email: r.email as string,
        fullName: r.full_name as string | null,
        status: r.status as RecipientStatus,
        sentAt: iso(r.sent_at),
        openedAt: iso(r.opened_at),
        clickedAt: iso(r.clicked_at),
        error: r.error as string | null,
      })),
      total,
      q,
    );
  }

  /* ------------------------------ job gửi ------------------------------ */

  /**
   * Một lượt của job: (1) chiến dịch đến giờ => chốt danh sách người nhận, chuyển "sending";
   * (2) gửi tối đa `batch` email đang chờ; (3) hết email chờ => "sent".
   * Khóa dòng bằng FOR UPDATE SKIP LOCKED nên chạy nhiều instance cũng không gửi trùng.
   */
  async tick(
    batch: number,
  ): Promise<{ started: number; sent: number; failed: number }> {
    let started = 0;
    await this.ds.transaction(async (m) => {
      const due = await m.query<{ id: string; seller_id: string }[]>(
        `SELECT id, seller_id FROM email_campaigns
          WHERE status = 'scheduled' AND scheduled_at <= now()
          ORDER BY scheduled_at LIMIT 5 FOR UPDATE SKIP LOCKED`,
      );
      for (const c of due) {
        const ids = (
          await m
            .getRepository(CampaignSegment)
            .find({ where: { campaignId: c.id } })
        ).map((s) => s.segmentId);
        await this.segments.refreshDynamic(m, c.seller_id, ids);
        const params: unknown[] = ids.length
          ? [c.seller_id, ids, c.id]
          : [c.seller_id, c.id];
        const campaignParam = ids.length ? '$3' : '$2';
        await m.query(
          `INSERT INTO campaign_recipients (campaign_id, contact_id, email)
           SELECT ${campaignParam}, a.id, a.email FROM (${audienceSql(ids.length ? '$2' : null)}) a
           LIMIT ${this.maxRecipients}
           ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
          params,
        );
        await m.query(
          `UPDATE email_campaigns SET status = 'sending', updated_at = now(),
             recipient_count = (SELECT COUNT(*) FROM campaign_recipients WHERE campaign_id = $1)
           WHERE id = $1`,
          [c.id],
        );
        started++;
      }
    });

    let sent = 0;
    let failed = 0;
    await this.ds.transaction(async (m) => {
      const rows = await m.query<
        {
          id: string;
          campaign_id: string;
          contact_id: string;
          email: string;
          contact_status: string;
          seller_id: string;
          subject: string;
          body_html: string;
        }[]
      >(
        `SELECT r.id, r.campaign_id, r.contact_id, r.email, c.status AS contact_status,
                e.seller_id, e.subject, e.body_html
           FROM campaign_recipients r
           JOIN email_campaigns e ON e.id = r.campaign_id AND e.status = 'sending'
           JOIN contacts c ON c.id = r.contact_id
          WHERE r.status = 'pending'
          ORDER BY e.scheduled_at, r.id
          LIMIT ${batch}
          FOR UPDATE OF r SKIP LOCKED`,
      );
      const sellers = new Map<string, { name: string }>();
      for (const r of rows) {
        if (r.contact_status !== 'active') {
          await this.mark(
            m,
            r.id,
            RecipientStatus.Failed,
            'Khách đã hủy đăng ký nhận email',
          );
          failed++;
          continue;
        }
        if (!sellers.has(r.seller_id))
          sellers.set(r.seller_id, await this.seller(m, r.seller_id));
        const seller = sellers.get(r.seller_id)!;
        const unsubscribe = this.links.unsubscribeUrl(r.contact_id);
        try {
          await this.mail.send({
            to: r.email,
            fromName: `${seller.name} qua Artium`,
            subject: r.subject,
            html: emailLayout({
              sellerName: seller.name,
              bodyHtml: trackLinks(r.body_html, (url) =>
                this.links.clickUrl(r.id, url),
              ),
              footerHtml: `Bạn nhận email này vì là khách của ${escapeHtml(seller.name)} trên Artium. <a href="${escapeHtml(unsubscribe)}" style="color:#767676">Hủy đăng ký</a>`,
              pixelUrl: this.links.openPixelUrl(r.id),
            }),
            text: `${htmlToText(r.body_html)}\n\n—\nHủy đăng ký: ${unsubscribe}`,
            unsubscribeUrl: unsubscribe,
          });
        } catch (e) {
          await this.mark(
            m,
            r.id,
            RecipientStatus.Failed,
            (e as Error).message.slice(0, 500),
          );
          failed++;
          continue;
        }
        await this.mark(m, r.id, RecipientStatus.Sent, null);
        sent++;
      }
      await m.query(
        `UPDATE email_campaigns e SET status = 'sent', sent_at = now(), updated_at = now()
          WHERE e.status = 'sending'
            AND NOT EXISTS (SELECT 1 FROM campaign_recipients r WHERE r.campaign_id = e.id AND r.status = 'pending')`,
      );
    });
    return { started, sent, failed };
  }

  private async mark(
    m: EntityManager,
    id: string,
    status: RecipientStatus,
    error: string | null,
  ): Promise<void> {
    await m.query(
      `UPDATE campaign_recipients SET status = $2::recipient_status, error = $3,
         sent_at = CASE WHEN $2::recipient_status = 'sent' THEN now() ELSE sent_at END
       WHERE id = $1`,
      [id, status, error],
    );
  }

  /* ------------------------------ nội bộ ------------------------------ */

  private async seller(
    m: EntityManager,
    sellerId: string,
  ): Promise<{ name: string; email: string | null }> {
    const [u] = await m.query<{ full_name: string; email: string }[]>(
      `SELECT full_name, email FROM user_summaries WHERE user_id = $1`,
      [sellerId],
    );
    return { name: u?.full_name?.trim() || 'Nghệ sĩ', email: u?.email ?? null };
  }

  private async checkSegments(
    m: EntityManager,
    user: AuthUser,
    ids: string[],
  ): Promise<void> {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const n = await m
      .getRepository(Segment)
      .count({ where: { id: In(unique), sellerId: user.id } });
    if (n !== unique.length)
      throw new BadRequestException('Có nhóm khách không tồn tại');
  }

  private async setSegments(
    m: EntityManager,
    id: string,
    ids: string[],
  ): Promise<void> {
    await m.delete(CampaignSegment, { campaignId: id });
    const unique = [...new Set(ids)];
    if (unique.length) {
      await m.insert(
        CampaignSegment,
        unique.map((segmentId) => ({ campaignId: id, segmentId })),
      );
    }
  }

  private async own(
    m: EntityManager,
    user: AuthUser,
    id: string,
    lock = false,
  ): Promise<EmailCampaign> {
    const c = await m.getRepository(EmailCampaign).findOne({
      where: { id, sellerId: user.id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!c) throw new NotFoundException(CAMPAIGN_NOT_FOUND);
    return c;
  }

  private async views(rows: EmailCampaign[]): Promise<CampaignView[]> {
    if (!rows.length) return [];
    const ids = rows.map((c) => c.id);
    const segs = await this.ds.query<
      { campaign_id: string; id: string; name: string; member_count: number }[]
    >(
      `SELECT cs.campaign_id, s.id, s.name, s.member_count FROM campaign_segments cs
         JOIN segments s ON s.id = cs.segment_id WHERE cs.campaign_id = ANY($1) ORDER BY s.name`,
      [ids],
    );
    const stats = await this.ds.query<
      { campaign_id: string; sent: number; failed: number; pending: number }[]
    >(
      `SELECT campaign_id,
              COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
              COUNT(*) FILTER (WHERE status IN ('failed', 'bounced'))::int AS failed,
              COUNT(*) FILTER (WHERE status = 'pending')::int AS pending
         FROM campaign_recipients WHERE campaign_id = ANY($1) GROUP BY campaign_id`,
      [ids],
    );
    const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
    return rows.map((c) => {
      const st = stats.find((s) => s.campaign_id === c.id);
      return {
        id: c.id,
        name: c.name,
        subject: c.subject,
        body: htmlToText(c.bodyHtml),
        bodyHtml: c.bodyHtml,
        status: c.status,
        scheduledAt: iso(c.scheduledAt),
        sentAt: iso(c.sentAt),
        segments: segs
          .filter((s) => s.campaign_id === c.id)
          .map((s) => ({
            id: s.id,
            name: s.name,
            memberCount: s.member_count,
          })),
        recipientCount: c.recipientCount,
        sentCount: st?.sent ?? 0,
        failedCount: st?.failed ?? 0,
        pendingCount: st?.pending ?? 0,
        openedCount: c.openedCount,
        clickedCount: c.clickedCount,
        createdAt: new Date(c.createdAt).toISOString(),
        updatedAt: new Date(c.updatedAt).toISOString(),
      };
    });
  }
}
