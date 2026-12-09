import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Event } from './event.entity';

export enum RegistrationSource {
  Online = 'online',
  Invite = 'invite',
  WalkIn = 'walk_in',
}

export enum RegistrationStatus {
  Registered = 'registered',
  Waitlisted = 'waitlisted',
  Cancelled = 'cancelled',
}

/** Đăng ký tham dự. Hủy rồi đăng ký lại => dùng lại dòng cũ (unique theo event + user). */
@Entity('event_registrations')
@Unique('uq_event_registrations_user', ['eventId', 'userId'])
@Unique('uq_event_registrations_guest_email', ['eventId', 'guestEmail'])
@Check(
  'chk_event_registrations_who',
  `"user_id" IS NOT NULL OR "guest_email" IS NOT NULL`,
)
@Check('chk_event_registrations_guests', `"guest_count" BETWEEN 1 AND 10`)
@Index('idx_event_registrations_event_status', ['eventId', 'status'])
@Index('idx_event_registrations_user', ['userId'])
export class EventRegistration {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId!: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ name: 'guest_name', type: 'varchar', length: 255, nullable: true })
  guestName!: string | null;

  @Column({ name: 'guest_email', type: 'varchar', length: 320, nullable: true })
  guestEmail!: string | null;

  /** Số chỗ giữ cho đăng ký này (bản thân + người đi cùng). */
  @Column({ name: 'guest_count', type: 'smallint', default: 1 })
  guestCount!: number;

  @Column({
    type: 'enum',
    enum: RegistrationSource,
    enumName: 'registration_source',
    default: RegistrationSource.Online,
  })
  source!: RegistrationSource;

  @Column({
    type: 'enum',
    enum: RegistrationStatus,
    enumName: 'registration_status',
    default: RegistrationStatus.Registered,
  })
  status!: RegistrationStatus;

  @Column({ name: 'checked_in_at', type: 'timestamptz', nullable: true })
  checkedInAt!: Date | null;

  @Column({ name: 'checked_in_by', type: 'uuid', nullable: true })
  checkedInBy!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => Event, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_event_registrations_event',
  })
  event?: Event;
}
