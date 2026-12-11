import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

export enum ContactSource {
  Manual = 'manual',
  Purchase = 'purchase',
  Event = 'event',
  Inquiry = 'inquiry',
  Import = 'import',
  /** Đăng ký nhận bản tin trên trang portfolio. */
  Website = 'website',
}

export enum ContactStatus {
  Active = 'active',
  Unsubscribed = 'unsubscribed',
  Bounced = 'bounced',
}

/**
 * Danh bạ khách của từng nghệ sĩ. Email luôn lưu chữ thường (unique theo nghệ sĩ).
 * total_orders / total_spent / last_order_at: cộng dồn từ event commerce (đơn + hóa đơn đã trả).
 */
@Entity('contacts')
@Unique('uq_contacts_seller_email', ['sellerId', 'email'])
@Check('chk_contacts_totals', `"total_orders" >= 0 AND "total_spent" >= 0`)
@Check('chk_contacts_email_lower', `"email" = lower("email")`)
@Index('idx_contacts_seller_status', ['sellerId', 'status'])
@Index('idx_contacts_seller_user', ['sellerId', 'userId'])
export class Contact {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 255, nullable: true })
  fullName!: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  @Column({
    type: 'enum',
    enum: ContactSource,
    enumName: 'contact_source',
    default: ContactSource.Manual,
  })
  source!: ContactSource;

  @Column({
    type: 'enum',
    enum: ContactStatus,
    enumName: 'contact_status',
    default: ContactStatus.Active,
  })
  status!: ContactStatus;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  tags!: string[];

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ name: 'total_orders', type: 'int', default: 0 })
  totalOrders!: number;

  @Column({ name: 'total_spent', type: 'bigint', default: 0 })
  totalSpent!: string;

  @Column({ name: 'last_order_at', type: 'timestamptz', nullable: true })
  lastOrderAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
