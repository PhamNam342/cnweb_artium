import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Event } from './event.entity';

/** Phản hồi của người được mời (Figma "RSVP Status": Going / Maybe / Not going / Email sent). */
export enum InviteRsvp {
  Pending = 'pending',
  Going = 'going',
  Maybe = 'maybe',
  NotGoing = 'not_going',
}

/** Trạng thái gửi email mời ("Email sent" / "Undelivered"). */
export enum InviteDelivery {
  Pending = 'pending',
  Sent = 'sent',
  Failed = 'failed',
}

/**
 * Lời mời vào sự kiện qua email. Token trong link RSVP chỉ lưu hash (SHA-256);
 * gửi lại lời mời => tạo token mới, link cũ hết hiệu lực.
 * Phản hồi "Tham dự" tạo đăng ký thật (event_registrations, nguồn 'invite').
 */
@Entity('event_invites')
@Unique('uq_event_invites_email', ['eventId', 'email'])
@Unique('uq_event_invites_token', ['tokenHash'])
@Check('chk_event_invites_email_lower', `"email" = lower("email")`)
@Index('idx_event_invites_event_rsvp', ['eventId', 'rsvp'])
@Index('idx_event_invites_user', ['userId'])
export class EventInvite {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId!: string;

  @ManyToOne(() => Event, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_event_invites_event',
  })
  event?: Event;

  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  name!: string | null;

  /** Tài khoản Artium có cùng email (nếu có). */
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ name: 'token_hash', type: 'char', length: 64 })
  tokenHash!: string;

  @Column({
    type: 'enum',
    enum: InviteRsvp,
    enumName: 'invite_rsvp',
    default: InviteRsvp.Pending,
  })
  rsvp!: InviteRsvp;

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt!: Date | null;

  @Column({
    type: 'enum',
    enum: InviteDelivery,
    enumName: 'invite_delivery',
    default: InviteDelivery.Pending,
  })
  delivery!: InviteDelivery;

  @Column({
    name: 'delivery_error',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  deliveryError!: string | null;

  @Column({
    name: 'invited_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  invitedAt!: Date;

  @Column({ name: 'last_sent_at', type: 'timestamptz', nullable: true })
  lastSentAt!: Date | null;
}
