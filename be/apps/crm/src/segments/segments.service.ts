import type { AuthUser } from '@app/common';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import {
  PreviewSegmentDto,
  SaveSegmentDto,
  SegmentMembersDto,
} from './dto/segment.dto';
import { rulesToSql } from './segment-rules';
import { Segment, SegmentRule, SegmentType } from './segment.entity';

export interface SegmentView {
  id: string;
  name: string;
  type: SegmentType;
  rules: SegmentRule[] | null;
  memberCount: number;
  lastComputedAt: string | null;
  createdAt: string;
}

export const SEGMENT_NOT_FOUND = 'Không tìm thấy nhóm khách';

/** Nhóm khách. Nhóm động được tính lại khi xem danh sách / chi tiết / dùng cho chiến dịch. */
@Injectable()
export class SegmentsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async list(user: AuthUser): Promise<SegmentView[]> {
    const rows = await this.ds.getRepository(Segment).find({
      where: { sellerId: user.id },
      order: { createdAt: 'DESC' },
    });
    for (const s of rows) {
      if (s.type === SegmentType.Dynamic)
        await this.recompute(this.ds.manager, s);
    }
    return rows.map((s) => this.view(s));
  }

  async get(user: AuthUser, id: string): Promise<SegmentView> {
    const s = await this.own(this.ds.manager, user, id);
    if (s.type === SegmentType.Dynamic)
      await this.recompute(this.ds.manager, s);
    return this.view(s);
  }

  async create(user: AuthUser, dto: SaveSegmentDto): Promise<SegmentView> {
    const id = await this.ds.transaction(async (m) => {
      const s = await m.getRepository(Segment).save(
        m.getRepository(Segment).create({
          sellerId: user.id,
          name: dto.name,
          type: dto.type,
          rules:
            dto.type === SegmentType.Dynamic
              ? (dto.rules as SegmentRule[])
              : null,
        }),
      );
      if (s.type === SegmentType.Dynamic) await this.recompute(m, s);
      else if (dto.contactIds?.length)
        await this.addMembers(m, user, s, dto.contactIds);
      return s.id;
    });
    return this.get(user, id);
  }

  async update(
    user: AuthUser,
    id: string,
    dto: SaveSegmentDto,
  ): Promise<SegmentView> {
    await this.ds.transaction(async (m) => {
      const s = await this.own(m, user, id);
      if (dto.type !== s.type) {
        throw new BadRequestException(
          'Không đổi được loại nhóm, hãy tạo nhóm mới',
        );
      }
      s.name = dto.name;
      if (s.type === SegmentType.Dynamic) {
        s.rules = dto.rules as SegmentRule[];
        await m.getRepository(Segment).save(s);
        await this.recompute(m, s);
      } else {
        await m.getRepository(Segment).save(s);
      }
    });
    return this.get(user, id);
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const s = await this.own(this.ds.manager, user, id);
    await this.ds.getRepository(Segment).delete({ id: s.id });
  }

  /** Đếm thử số khách khớp điều kiện (trước khi lưu nhóm động). */
  async preview(
    user: AuthUser,
    dto: PreviewSegmentDto,
  ): Promise<{ count: number }> {
    const { sql, params } = rulesToSql(dto.rules, 2);
    const [{ count }] = await this.ds.query<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count FROM contacts c WHERE c.seller_id = $1 AND ${sql}`,
      [user.id, ...params],
    );
    return { count };
  }

  async addMembersFor(
    user: AuthUser,
    id: string,
    dto: SegmentMembersDto,
  ): Promise<SegmentView> {
    await this.ds.transaction(async (m) => {
      const s = await this.own(m, user, id);
      if (s.type !== SegmentType.Static) {
        throw new BadRequestException(
          'Nhóm theo điều kiện tự tính thành viên, không thêm tay được',
        );
      }
      await this.addMembers(m, user, s, dto.contactIds);
    });
    return this.get(user, id);
  }

  async removeMember(
    user: AuthUser,
    id: string,
    contactId: string,
  ): Promise<SegmentView> {
    await this.ds.transaction(async (m) => {
      const s = await this.own(m, user, id);
      if (s.type !== SegmentType.Static) {
        throw new BadRequestException(
          'Nhóm theo điều kiện tự tính thành viên, không bớt tay được',
        );
      }
      await m.query(
        `DELETE FROM segment_members WHERE segment_id = $1 AND contact_id = $2`,
        [s.id, contactId],
      );
      await this.recount(m, s);
    });
    return this.get(user, id);
  }

  /** Tính lại thành viên của mọi nhóm động trong danh sách id (dùng khi gửi chiến dịch). */
  async refreshDynamic(
    m: EntityManager,
    sellerId: string,
    ids: string[],
  ): Promise<void> {
    if (!ids.length) return;
    const rows = await m.getRepository(Segment).find({ where: { sellerId } });
    for (const s of rows) {
      if (ids.includes(s.id) && s.type === SegmentType.Dynamic)
        await this.recompute(m, s);
    }
  }

  async own(m: EntityManager, user: AuthUser, id: string): Promise<Segment> {
    const s = await m
      .getRepository(Segment)
      .findOne({ where: { id, sellerId: user.id } });
    if (!s) throw new NotFoundException(SEGMENT_NOT_FOUND);
    return s;
  }

  private async addMembers(
    m: EntityManager,
    user: AuthUser,
    s: Segment,
    contactIds: string[],
  ): Promise<void> {
    const ids = [...new Set(contactIds)];
    const [{ n }] = await m.query<{ n: number }[]>(
      `SELECT COUNT(*)::int AS n FROM contacts WHERE seller_id = $1 AND id = ANY($2)`,
      [user.id, ids],
    );
    if (n !== ids.length)
      throw new BadRequestException('Có khách không thuộc danh bạ của bạn');
    await m.query(
      `INSERT INTO segment_members (segment_id, contact_id)
       SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
      [s.id, ids],
    );
    await this.recount(m, s);
  }

  private async recompute(m: EntityManager, s: Segment): Promise<void> {
    const { sql, params } = rulesToSql(s.rules ?? [], 3);
    await m.query(`DELETE FROM segment_members WHERE segment_id = $1`, [s.id]);
    await m.query(
      `INSERT INTO segment_members (segment_id, contact_id)
       SELECT $1, c.id FROM contacts c WHERE c.seller_id = $2 AND ${sql}`,
      [s.id, s.sellerId, ...params],
    );
    s.lastComputedAt = new Date();
    await this.recount(m, s);
  }

  private async recount(m: EntityManager, s: Segment): Promise<void> {
    const [{ n }] = await m.query<{ n: number }[]>(
      `SELECT COUNT(*)::int AS n FROM segment_members WHERE segment_id = $1`,
      [s.id],
    );
    s.memberCount = n;
    await m.query(
      `UPDATE segments SET member_count = $2, last_computed_at = COALESCE($3, last_computed_at) WHERE id = $1`,
      [s.id, n, s.lastComputedAt],
    );
  }

  private view(s: Segment): SegmentView {
    return {
      id: s.id,
      name: s.name,
      type: s.type,
      rules: s.rules,
      memberCount: s.memberCount,
      lastComputedAt: s.lastComputedAt
        ? new Date(s.lastComputedAt).toISOString()
        : null,
      createdAt: new Date(s.createdAt).toISOString(),
    };
  }
}
