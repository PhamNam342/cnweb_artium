import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Contact } from '../contacts/contact.entity';
import { Segment } from '../segments/segment.entity';

export enum CampaignStatus {
  Draft = 'draft',
  Scheduled = 'scheduled',
  Sending = 'sending',
  Sent = 'sent',
  Cancelled = 'cancelled',
}

export enum RecipientStatus {
  Pending = 'pending',
  Sent = 'sent',
  Failed = 'failed',
  Bounced = 'bounced',
}

/** Chiến dịch email. Không gắn nhóm nào => gửi cho mọi contact đang active. */
@Entity('email_campaigns')
@Check(
  'chk_email_campaigns_counts',
  `"recipient_count" >= 0 AND "opened_count" >= 0 AND "clicked_count" >= 0`,
)
@Index('idx_email_campaigns_seller_status', ['sellerId', 'status'])
@Index('idx_email_campaigns_status_scheduled', ['status', 'scheduledAt'])
export class EmailCampaign {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ type: 'varchar', length: 255 })
  name!: string;

  @Column({ type: 'varchar', length: 255 })
  subject!: string;

  /** HTML do server dựng từ nội dung chữ (đã escape), không nhận HTML thô từ người dùng. */
  @Column({ name: 'body_html', type: 'text' })
  bodyHtml!: string;

  @Column({
    type: 'enum',
    enum: CampaignStatus,
    enumName: 'campaign_status',
    default: CampaignStatus.Draft,
  })
  status!: CampaignStatus;

  @Column({ name: 'scheduled_at', type: 'timestamptz', nullable: true })
  scheduledAt!: Date | null;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ name: 'recipient_count', type: 'int', default: 0 })
  recipientCount!: number;

  @Column({ name: 'opened_count', type: 'int', default: 0 })
  openedCount!: number;

  @Column({ name: 'clicked_count', type: 'int', default: 0 })
  clickedCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('campaign_segments')
export class CampaignSegment {
  @PrimaryColumn({ name: 'campaign_id', type: 'uuid' })
  campaignId!: string;

  @PrimaryColumn({ name: 'segment_id', type: 'uuid' })
  segmentId!: string;

  @ManyToOne(() => EmailCampaign, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'campaign_id',
    foreignKeyConstraintName: 'fk_campaign_segments_campaign',
  })
  campaign?: EmailCampaign;

  @ManyToOne(() => Segment, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'segment_id',
    foreignKeyConstraintName: 'fk_campaign_segments_segment',
  })
  segment?: Segment;
}

@Entity('campaign_recipients')
@Unique('uq_campaign_recipients', ['campaignId', 'contactId'])
@Index('idx_campaign_recipients_campaign_status', ['campaignId', 'status'])
export class CampaignRecipient {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'campaign_id', type: 'uuid' })
  campaignId!: string;

  @Column({ name: 'contact_id', type: 'uuid' })
  contactId!: string;

  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @Column({
    type: 'enum',
    enum: RecipientStatus,
    enumName: 'recipient_status',
    default: RecipientStatus.Pending,
  })
  status!: RecipientStatus;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ name: 'opened_at', type: 'timestamptz', nullable: true })
  openedAt!: Date | null;

  @Column({ name: 'clicked_at', type: 'timestamptz', nullable: true })
  clickedAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @ManyToOne(() => EmailCampaign, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'campaign_id',
    foreignKeyConstraintName: 'fk_campaign_recipients_campaign',
  })
  campaign?: EmailCampaign;

  @ManyToOne(() => Contact, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'contact_id',
    foreignKeyConstraintName: 'fk_campaign_recipients_contact',
  })
  contact?: Contact;
}
