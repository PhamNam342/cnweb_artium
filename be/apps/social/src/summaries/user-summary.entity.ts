import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * PROJECTION từ identity (event identity.user.* và identity.seller_profile.upserted).
 * Chỉ đọc ở social: hiển thị tên / avatar trong bình luận, danh sách theo dõi, moment.
 */
@Entity('user_summaries')
@Index('idx_user_summaries_email', ['email'])
export class UserSummary {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 255 })
  fullName!: string;

  @Column({ name: 'avatar_url', type: 'varchar', length: 1024, nullable: true })
  avatarUrl!: string | null;

  /** Email (chữ thường) — để khớp người được mời vào sự kiện với tài khoản Artium. */
  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null;

  /** false khi tài khoản bị quản trị viên khóa (identity.user.updated status=suspended). */
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  /** NULL nếu không phải nghệ sĩ. */
  @Column({ name: 'seller_slug', type: 'varchar', length: 120, nullable: true })
  sellerSlug!: string | null;

  /** = occurredAt của event mới nhất đã áp dụng (chặn event đến trễ ghi đè). */
  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
