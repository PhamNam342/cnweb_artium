import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Các thao tác được ghi nhật ký. */
export enum AdminAction {
  UserSuspended = 'user.suspended',
  UserReactivated = 'user.reactivated',
  UserRoleChanged = 'user.role_changed',
  SellerVerified = 'seller.verified',
  SellerRejected = 'seller.rejected',
}

/** Nhật ký thao tác của quản trị viên (chỉ ghi thêm, không sửa / xóa). */
@Entity('admin_audit_logs')
@Index('idx_admin_audit_target', ['targetType', 'targetId', 'createdAt'])
@Index('idx_admin_audit_created', ['createdAt'])
export class AdminAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'admin_id', type: 'uuid' })
  adminId!: string;

  @Column({ type: 'varchar', length: 50 })
  action!: string;

  /** 'user' | 'seller_profile' */
  @Column({ name: 'target_type', type: 'varchar', length: 30 })
  targetType!: string;

  @Column({ name: 'target_id', type: 'uuid' })
  targetId!: string;

  @Column({ type: 'varchar', length: 500 })
  summary!: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  meta!: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
