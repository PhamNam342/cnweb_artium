import type { AuthUser } from '@app/common';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { SegmentsService } from '../segments/segments.service';
import { ResolveAudienceDto } from './audience.dto';

/** Tối đa số người nhận sau khi gộp (khớp giới hạn lời mời của một sự kiện). */
export const AUDIENCE_MAX = 2000;

export interface AudienceRecipient {
  contactId: string;
  email: string;
  name: string | null;
}

/**
 * Đổi lựa chọn trong modal mời (khách, nhóm, "tất cả khách") thành danh sách email người nhận.
 * Dùng cho các tính năng ngoài CRM cần gửi tới danh bạ — VD mời vào sự kiện (social).
 * Chỉ lấy khách đang nhận email (status = active) thuộc danh bạ của người gọi.
 */
@Injectable()
export class AudienceService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly segments: SegmentsService,
  ) {}

  async resolve(
    user: AuthUser,
    dto: ResolveAudienceDto,
  ): Promise<{ recipients: AudienceRecipient[]; total: number }> {
    const contactIds = [...new Set(dto.contactIds ?? [])];
    const segmentIds = [...new Set(dto.segmentIds ?? [])];
    if (!contactIds.length && !segmentIds.length && !dto.allContacts) {
      return { recipients: [], total: 0 };
    }
    return this.ds.transaction(async (m) => {
      if (segmentIds.length) {
        const [{ n }] = await m.query<{ n: number }[]>(
          `SELECT COUNT(*)::int AS n FROM segments WHERE seller_id = $1 AND id = ANY($2)`,
          [user.id, segmentIds],
        );
        if (n !== segmentIds.length) {
          throw new BadRequestException('Có nhóm khách không tồn tại');
        }
        await this.segments.refreshDynamic(m, user.id, segmentIds);
      }
      if (contactIds.length) {
        const [{ n }] = await m.query<{ n: number }[]>(
          `SELECT COUNT(*)::int AS n FROM contacts WHERE seller_id = $1 AND id = ANY($2)`,
          [user.id, contactIds],
        );
        if (n !== contactIds.length) {
          throw new BadRequestException('Có khách không thuộc danh bạ của bạn');
        }
      }
      const rows = await m.query<
        { id: string; email: string; full_name: string | null }[]
      >(
        `SELECT c.id, c.email, c.full_name
           FROM contacts c
          WHERE c.seller_id = $1 AND c.status = 'active'
            AND ($2::boolean
                 OR c.id = ANY($3::uuid[])
                 OR EXISTS (SELECT 1 FROM segment_members sm
                             WHERE sm.contact_id = c.id AND sm.segment_id = ANY($4::uuid[])))
          ORDER BY c.full_name NULLS LAST, c.email
          LIMIT $5`,
        [user.id, !!dto.allContacts, contactIds, segmentIds, AUDIENCE_MAX + 1],
      );
      if (rows.length > AUDIENCE_MAX) {
        throw new BadRequestException(
          `Tối đa ${AUDIENCE_MAX} người nhận mỗi lần — hãy chọn nhóm nhỏ hơn`,
        );
      }
      return {
        recipients: rows.map((r) => ({
          contactId: r.id,
          email: r.email,
          name: r.full_name,
        })),
        total: rows.length,
      };
    });
  }
}
