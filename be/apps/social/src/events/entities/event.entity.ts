import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum EventType {
  Exhibition = 'exhibition',
  Opening = 'opening',
  Workshop = 'workshop',
  Talk = 'talk',
  Online = 'online',
}

export enum EventStatus {
  Draft = 'draft',
  Published = 'published',
  Cancelled = 'cancelled',
  Completed = 'completed',
}

export enum EventVisibility {
  Public = 'public',
  /** Không hiện trong danh sách công khai; ai có link vẫn xem và đăng ký được. */
  InviteOnly = 'invite_only',
}

export interface EventLocation {
  mode: 'offline' | 'online';
  venue?: string | null;
  address?: string | null;
  url?: string | null;
}

/** Sự kiện miễn phí do nghệ sĩ tổ chức (triển lãm, khai mạc, workshop, talk, online). */
@Entity('events')
@Check('chk_events_time', `"ends_at" > "starts_at"`)
@Check('chk_events_capacity', `"capacity" IS NULL OR "capacity" > 0`)
@Check(
  'chk_events_registered',
  `"registered_count" >= 0 AND ("capacity" IS NULL OR "registered_count" <= "capacity")`,
)
@Check(
  'chk_events_deadline',
  `"registration_deadline" IS NULL OR "registration_deadline" <= "ends_at"`,
)
@Index('idx_events_organizer_status', ['organizerId', 'status'])
@Index('idx_events_status_starts', ['status', 'startsAt'])
export class Event {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'organizer_id', type: 'uuid' })
  organizerId!: string;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'enum', enum: EventType, enumName: 'event_type' })
  type!: EventType;

  @Column({
    type: 'enum',
    enum: EventStatus,
    enumName: 'event_status',
    default: EventStatus.Draft,
  })
  status!: EventStatus;

  @Column({
    type: 'enum',
    enum: EventVisibility,
    enumName: 'event_visibility',
    default: EventVisibility.Public,
  })
  visibility!: EventVisibility;

  @Column({ name: 'starts_at', type: 'timestamptz' })
  startsAt!: Date;

  @Column({ name: 'ends_at', type: 'timestamptz' })
  endsAt!: Date;

  @Column({ type: 'varchar', length: 64, default: 'Asia/Ho_Chi_Minh' })
  timezone!: string;

  @Column({ type: 'jsonb' })
  location!: EventLocation;

  @Column({
    name: 'cover_image_url',
    type: 'varchar',
    length: 1024,
    nullable: true,
  })
  coverImageUrl!: string | null;

  /** NULL = không giới hạn chỗ. */
  @Column({ type: 'int', nullable: true })
  capacity!: number | null;

  @Column({
    name: 'registration_deadline',
    type: 'timestamptz',
    nullable: true,
  })
  registrationDeadline!: Date | null;

  /** Tổng số chỗ đã giữ (cộng guest_count của các đăng ký 'registered'). */
  @Column({ name: 'registered_count', type: 'int', default: 0 })
  registeredCount!: number;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  /** Quản trị viên ẩn vì vi phạm — chỉ người tổ chức còn thấy (kèm lý do). */
  @Column({ name: 'moderation_hidden_at', type: 'timestamptz', nullable: true })
  moderationHiddenAt!: Date | null;

  @Column({
    name: 'moderation_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  moderationReason!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
