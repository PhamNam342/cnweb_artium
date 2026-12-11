import type { AuthUser, Page } from '@app/common';
import { toPage } from '@app/common';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Contact, ContactSource, ContactStatus } from './contact.entity';
import {
  BulkContactsDto,
  ContactListQueryDto,
  CreateContactDto,
  ImportContactsDto,
  UpdateContactDto,
} from './dto/contact.dto';

export interface ContactView {
  id: string;
  userId: string | null;
  email: string;
  fullName: string | null;
  phone: string | null;
  source: ContactSource;
  status: ContactStatus;
  tags: string[];
  notes: string | null;
  totalOrders: number;
  totalSpent: number;
  lastOrderAt: string | null;
  createdAt: string;
  segments: { id: string; name: string }[];
}

export interface ContactStats {
  total: number;
  active: number;
  customers: number;
  revenue: number;
}

export const CONTACT_NOT_FOUND = 'Không tìm thấy khách trong danh bạ';

const SORT_SQL: Record<string, string> = {
  recent: 'c.created_at DESC, c.id DESC',
  spent: 'c.total_spent DESC, c.created_at DESC, c.id DESC',
  last_order: 'c.last_order_at DESC NULLS LAST, c.id DESC',
  name: 'lower(COALESCE(c.full_name, c.email)) ASC, c.id ASC',
};

/** Danh bạ khách của nghệ sĩ: xem, thêm, sửa, xóa, nhập hàng loạt, gắn nhãn. */
@Injectable()
export class ContactsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async list(
    user: AuthUser,
    q: ContactListQueryDto,
  ): Promise<Page<ContactView> & { stats: ContactStats }> {
    const where: string[] = ['c.seller_id = $1'];
    const params: unknown[] = [user.id];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (q.q) {
      params.push(`%${q.q.replace(/[\\%_]/g, '\\$&')}%`);
      const i = params.length;
      where.push(
        `(c.email ILIKE $${i} OR c.full_name ILIKE $${i} OR c.phone ILIKE $${i})`,
      );
    }
    if (q.status) add('c.status = ?', q.status);
    if (q.source) add('c.source = ?', q.source);
    if (q.tag) add('? = ANY(c.tags)', q.tag);
    if (q.segmentId) {
      add(
        'EXISTS (SELECT 1 FROM segment_members sm WHERE sm.contact_id = c.id AND sm.segment_id = ?)',
        q.segmentId,
      );
    }
    const whereSql = where.join(' AND ');
    const [{ total }] = await this.ds.query<{ total: number }[]>(
      `SELECT COUNT(*)::int AS total FROM contacts c WHERE ${whereSql}`,
      params,
    );
    const rows = await this.ds.query<Record<string, unknown>[]>(
      `SELECT c.* FROM contacts c WHERE ${whereSql}
        ORDER BY ${SORT_SQL[q.sort] ?? SORT_SQL.recent}
        LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
      params,
    );
    const [stats] = await this.ds.query<
      { total: number; active: number; customers: number; revenue: string }[]
    >(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'active')::int AS active,
              COUNT(*) FILTER (WHERE total_orders > 0)::int AS customers,
              COALESCE(SUM(total_spent), 0)::bigint AS revenue
         FROM contacts WHERE seller_id = $1`,
      [user.id],
    );
    const contacts = rows.map((r) =>
      this.ds.getRepository(Contact).create(this.fromRow(r)),
    );
    return {
      ...toPage(await this.views(contacts), total, q),
      stats: { ...stats, revenue: Number(stats.revenue) },
    };
  }

  async get(user: AuthUser, id: string): Promise<ContactView> {
    const [view] = await this.views([
      await this.own(this.ds.manager, user, id),
    ]);
    return view;
  }

  async create(user: AuthUser, dto: CreateContactDto): Promise<ContactView> {
    const repo = this.ds.getRepository(Contact);
    if (await repo.exists({ where: { sellerId: user.id, email: dto.email } })) {
      throw new ConflictException('Email này đã có trong danh bạ');
    }
    const c = await repo.save(
      repo.create({
        sellerId: user.id,
        email: dto.email,
        fullName: dto.fullName ?? null,
        phone: dto.phone ?? null,
        tags: dto.tags ?? [],
        notes: dto.notes ?? null,
        source: ContactSource.Manual,
      }),
    );
    return this.get(user, c.id);
  }

  async update(
    user: AuthUser,
    id: string,
    dto: UpdateContactDto,
  ): Promise<ContactView> {
    const c = await this.own(this.ds.manager, user, id);
    if (
      dto.status === ContactStatus.Active &&
      c.status === ContactStatus.Unsubscribed
    ) {
      throw new ConflictException(
        'Khách đã tự hủy đăng ký nhận email, không thể bật lại thay khách',
      );
    }
    if (dto.fullName !== undefined) c.fullName = dto.fullName;
    if (dto.phone !== undefined) c.phone = dto.phone;
    if (dto.tags !== undefined) c.tags = dto.tags;
    if (dto.notes !== undefined) c.notes = dto.notes;
    if (dto.status !== undefined) c.status = dto.status;
    await this.ds.getRepository(Contact).save(c);
    return this.get(user, id);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const c = await this.own(this.ds.manager, user, id);
    await this.ds.getRepository(Contact).delete({ id: c.id });
  }

  /**
   * Nhập danh sách (đã đọc từ CSV ở FE). Email đã có: chỉ bổ sung tên / SĐT còn trống và gộp nhãn,
   * không đổi chỉ số mua hàng hay trạng thái hủy đăng ký.
   */
  async import(
    user: AuthUser,
    dto: ImportContactsDto,
  ): Promise<{ created: number; updated: number }> {
    const rows = new Map(dto.rows.map((r) => [r.email, r]));
    return this.ds.transaction(async (m) => {
      let created = 0;
      let updated = 0;
      for (const r of rows.values()) {
        const [res] = await m.query<{ inserted: boolean }[]>(
          `INSERT INTO contacts (seller_id, email, full_name, phone, tags, source)
           VALUES ($1, $2, $3, $4, $5, 'import')
           ON CONFLICT (seller_id, email) DO UPDATE SET
             full_name = COALESCE(contacts.full_name, EXCLUDED.full_name),
             phone = COALESCE(contacts.phone, EXCLUDED.phone),
             tags = ARRAY(SELECT DISTINCT unnest(contacts.tags || EXCLUDED.tags)),
             updated_at = now()
           RETURNING (xmax = 0) AS inserted`,
          [user.id, r.email, r.fullName ?? null, r.phone ?? null, r.tags ?? []],
        );
        if (res.inserted) created++;
        else updated++;
      }
      return { created, updated };
    });
  }

  async bulk(
    user: AuthUser,
    dto: BulkContactsDto,
  ): Promise<{ affected: number }> {
    if (dto.action !== 'delete' && !dto.tag) {
      throw new BadRequestException('Nhập nhãn');
    }
    const ids = [...new Set(dto.ids)];
    let res: [unknown, number];
    if (dto.action === 'delete') {
      res = await this.ds.query(
        `DELETE FROM contacts WHERE seller_id = $1 AND id = ANY($2)`,
        [user.id, ids],
      );
    } else if (dto.action === 'add_tag') {
      res = await this.ds.query(
        `UPDATE contacts SET tags = array_append(tags, $3), updated_at = now()
          WHERE seller_id = $1 AND id = ANY($2) AND NOT ($3 = ANY(tags))`,
        [user.id, ids, dto.tag],
      );
    } else {
      res = await this.ds.query(
        `UPDATE contacts SET tags = array_remove(tags, $3), updated_at = now()
          WHERE seller_id = $1 AND id = ANY($2) AND $3 = ANY(tags)`,
        [user.id, ids, dto.tag],
      );
    }
    return { affected: res[1] };
  }

  async tags(user: AuthUser): Promise<string[]> {
    const rows = await this.ds.query<{ tag: string }[]>(
      `SELECT DISTINCT unnest(tags) AS tag FROM contacts WHERE seller_id = $1 ORDER BY tag`,
      [user.id],
    );
    return rows.map((r) => r.tag);
  }

  /** Contact của chính người gọi; của người khác => 404. */
  async own(m: EntityManager, user: AuthUser, id: string): Promise<Contact> {
    const c = await m
      .getRepository(Contact)
      .findOne({ where: { id, sellerId: user.id } });
    if (!c) throw new NotFoundException(CONTACT_NOT_FOUND);
    return c;
  }

  async views(contacts: Contact[]): Promise<ContactView[]> {
    if (!contacts.length) return [];
    const seg = await this.ds.query<
      { contact_id: string; id: string; name: string }[]
    >(
      `SELECT sm.contact_id, s.id, s.name FROM segment_members sm
         JOIN segments s ON s.id = sm.segment_id
        WHERE sm.contact_id = ANY($1) ORDER BY s.name`,
      [contacts.map((c) => c.id)],
    );
    return contacts.map((c) => ({
      id: c.id,
      userId: c.userId,
      email: c.email,
      fullName: c.fullName,
      phone: c.phone,
      source: c.source,
      status: c.status,
      tags: c.tags,
      notes: c.notes,
      totalOrders: c.totalOrders,
      totalSpent: Number(c.totalSpent),
      lastOrderAt: c.lastOrderAt ? new Date(c.lastOrderAt).toISOString() : null,
      createdAt: new Date(c.createdAt).toISOString(),
      segments: seg
        .filter((s) => s.contact_id === c.id)
        .map((s) => ({ id: s.id, name: s.name })),
    }));
  }

  private fromRow(r: Record<string, unknown>): Partial<Contact> {
    return {
      id: r.id as string,
      sellerId: r.seller_id as string,
      userId: r.user_id as string | null,
      email: r.email as string,
      fullName: r.full_name as string | null,
      phone: r.phone as string | null,
      source: r.source as ContactSource,
      status: r.status as ContactStatus,
      tags: r.tags as string[],
      notes: r.notes as string | null,
      totalOrders: r.total_orders as number,
      totalSpent: r.total_spent as string,
      lastOrderAt: r.last_order_at as Date | null,
      createdAt: r.created_at as Date,
      updatedAt: r.updated_at as Date,
    };
  }
}
