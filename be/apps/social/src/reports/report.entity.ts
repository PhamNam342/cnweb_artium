import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum ReportTargetType {
  Artwork = 'artwork',
  Event = 'event',
  Comment = 'comment',
  User = 'user',
}

export enum ReportReason {
  Spam = 'spam',
  Inappropriate = 'inappropriate',
  Copyright = 'copyright',
  Scam = 'scam',
  Harassment = 'harassment',
  Other = 'other',
}

export enum ReportStatus {
  Open = 'open',
  Resolved = 'resolved',
  Dismissed = 'dismissed',
}

/** Cách xử lý: ẩn nội dung, khóa tài khoản người vi phạm, hoặc bỏ qua (không vi phạm). */
export enum ReportResolution {
  ContentHidden = 'content_hidden',
  UserSuspended = 'user_suspended',
  NoAction = 'no_action',
}

/**
 * Báo cáo vi phạm. Mỗi người chỉ có 1 báo cáo đang mở cho cùng một đối tượng;
 * quản trị viên xử lý theo đối tượng (đóng mọi báo cáo đang mở của đối tượng đó cùng lúc).
 */
@Entity('reports')
@Index(
  'uq_reports_open_per_reporter',
  ['reporterId', 'targetType', 'targetId'],
  {
    unique: true,
    where: `"status" = 'open'`,
  },
)
@Index('idx_reports_status_created', ['status', 'createdAt'])
@Index('idx_reports_target', ['targetType', 'targetId'])
export class Report {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'reporter_id', type: 'uuid' })
  reporterId!: string;

  @Column({
    name: 'target_type',
    type: 'enum',
    enum: ReportTargetType,
    enumName: 'report_target_type',
  })
  targetType!: ReportTargetType;

  @Column({ name: 'target_id', type: 'uuid' })
  targetId!: string;

  /** Chủ nội dung (người bị báo cáo). */
  @Column({ name: 'target_owner_id', type: 'uuid', nullable: true })
  targetOwnerId!: string | null;

  @Column({ type: 'enum', enum: ReportReason, enumName: 'report_reason' })
  reason!: ReportReason;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note!: string | null;

  @Column({
    type: 'enum',
    enum: ReportStatus,
    enumName: 'report_status',
    default: ReportStatus.Open,
  })
  status!: ReportStatus;

  @Column({ type: 'varchar', length: 30, nullable: true })
  resolution!: ReportResolution | null;

  @Column({
    name: 'resolution_note',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  resolutionNote!: string | null;

  @Column({ name: 'resolved_by', type: 'uuid', nullable: true })
  resolvedBy!: string | null;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
