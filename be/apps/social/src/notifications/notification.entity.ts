import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export const NotificationTypes = {
  ReactionCreated: 'social.reaction.created',
  CommentCreated: 'social.comment.created',
  CommentReplied: 'social.comment.replied',
  Followed: 'social.followed',
  ArtistArtworkPublished: 'artist.artwork.published',
  FollowedArtistArtworkPublished: 'followed_artist.artwork.published',
  OrderPaid: 'order.paid',
  BuyerOrderConfirmed: 'buyer.order.confirmed',
  BuyerOrderDelivered: 'buyer.order.delivered',
  SellerOrderDelivered: 'seller.order.delivered',
  SellerOrderCompleted: 'seller.order.completed',
  MessageReceived: 'social.message.received',
  OrderCompleted: 'order.completed',
  OrderCancelled: 'order.cancelled',
  OrderRefunded: 'order.refunded',
  SellerOrderShipped: 'seller_order.shipped',
  EventRegistered: 'event.registered',
  EventWaitlisted: 'event.waitlisted',
  EventPromoted: 'event.promoted',
  EventCancelled: 'event.cancelled',
  OrganizerEventRegistered: 'organizer.event.registered',
  FollowedArtistEventPublished: 'followed_artist.event.published',
  /** Báo cáo vi phạm của bạn đã được xử lý (gửi người báo cáo). */
  ReportResolved: 'report.resolved',
  /** Nội dung của bạn bị quản trị viên ẩn / gỡ (gửi chủ nội dung). */
  ContentModerated: 'moderation.content_hidden',
} as const;

export type NotificationType =
  (typeof NotificationTypes)[keyof typeof NotificationTypes];

@Entity('notifications')
@Index('idx_notifications_user_created', ['userId', 'createdAt'])
@Index('idx_notifications_user_unread', ['userId'], {
  where: '"read_at" IS NULL',
})
@Index(
  'uq_notifications_dedup',
  ['userId', 'type', 'actorId', 'targetType', 'targetId'],
  {
    unique: true,
    where: `"type" IN ('social.reaction.created', 'social.followed')`,
  },
)
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId!: string | null;

  @Column({ type: 'varchar', length: 64 })
  type!: string;

  @Column({ name: 'target_type', type: 'varchar', length: 32, nullable: true })
  targetType!: string | null;

  @Column({ name: 'target_id', type: 'uuid', nullable: true })
  targetId!: string | null;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  body!: string | null;

  @Column({ type: 'jsonb', default: () => `'{}'` })
  data!: Record<string, unknown>;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
