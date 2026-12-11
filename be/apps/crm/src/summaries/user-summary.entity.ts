import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Projection người dùng từ identity (email + tên) để tạo contact khi khách mua / đăng ký sự kiện. */
@Entity('user_summaries')
export class UserSummary {
  @PrimaryColumn({
    name: 'user_id',
    type: 'uuid',
    primaryKeyConstraintName: 'PK_crm_user_summaries',
  })
  userId!: string;

  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 255 })
  fullName!: string;

  /** Có khi người dùng là nghệ sĩ (link "xem trang nghệ sĩ" trên private view). */
  @Column({ name: 'seller_slug', type: 'varchar', length: 80, nullable: true })
  sellerSlug!: string | null;

  /** false khi tài khoản nghệ sĩ bị khóa => trang portfolio tạm ẩn. */
  @Column({ name: 'seller_active', type: 'boolean', default: true })
  sellerActive!: boolean;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
