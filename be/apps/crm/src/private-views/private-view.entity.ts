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

export enum PrivateViewStatus {
  Active = 'active',
  Expired = 'expired',
  Revoked = 'revoked',
}

/**
 * Phòng xem riêng qua link bí mật. Token = HMAC(secret, `${id}.${link_version}`), DB chỉ lưu SHA-256.
 * Đổi link => link_version + 1 => link cũ không còn khớp hash.
 */
@Entity('private_views')
@Unique('uq_private_views_token', ['accessTokenHash'])
@Check(
  'chk_private_views_limits',
  `("max_views" IS NULL OR "max_views" > 0) AND "view_count" >= 0 AND "link_version" > 0`,
)
@Index('idx_private_views_seller_status', ['sellerId', 'status'])
export class PrivateView {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ name: 'access_token_hash', type: 'char', length: 64 })
  accessTokenHash!: string;

  @Column({ name: 'link_version', type: 'int', default: 1 })
  linkVersion!: number;

  @Column({
    name: 'password_hash',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  passwordHash!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;

  @Column({ name: 'max_views', type: 'int', nullable: true })
  maxViews!: number | null;

  @Column({ name: 'view_count', type: 'int', default: 0 })
  viewCount!: number;

  @Column({ name: 'show_prices', type: 'boolean', default: true })
  showPrices!: boolean;

  @Column({ name: 'allow_purchase', type: 'boolean', default: true })
  allowPurchase!: boolean;

  @Column({
    type: 'enum',
    enum: PrivateViewStatus,
    enumName: 'private_view_status',
    default: PrivateViewStatus.Active,
  })
  status!: PrivateViewStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('private_view_artworks')
export class PrivateViewArtwork {
  @PrimaryColumn({ name: 'private_view_id', type: 'uuid' })
  privateViewId!: string;

  @PrimaryColumn({ name: 'artwork_id', type: 'uuid' })
  artworkId!: string;

  @Column({ name: 'display_order', type: 'int', default: 0 })
  displayOrder!: number;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @ManyToOne(() => PrivateView, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'private_view_id',
    foreignKeyConstraintName: 'fk_private_view_artworks_view',
  })
  view?: PrivateView;
}

@Entity('private_view_invitees')
@Unique('uq_private_view_invitees', ['privateViewId', 'email'])
export class PrivateViewInvitee {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'private_view_id', type: 'uuid' })
  privateViewId!: string;

  @Column({ name: 'contact_id', type: 'uuid', nullable: true })
  contactId!: string | null;

  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @CreateDateColumn({ name: 'invited_at', type: 'timestamptz' })
  invitedAt!: Date;

  @Column({ name: 'viewed_at', type: 'timestamptz', nullable: true })
  viewedAt!: Date | null;

  @ManyToOne(() => PrivateView, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'private_view_id',
    foreignKeyConstraintName: 'fk_private_view_invitees_view',
  })
  view?: PrivateView;

  @ManyToOne(() => Contact, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'contact_id',
    foreignKeyConstraintName: 'fk_private_view_invitees_contact',
  })
  contact?: Contact;
}
