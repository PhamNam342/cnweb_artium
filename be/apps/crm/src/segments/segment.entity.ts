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
  UpdateDateColumn,
} from 'typeorm';
import { Contact } from '../contacts/contact.entity';

export enum SegmentType {
  /** Thêm / bớt thành viên bằng tay. */
  Static = 'static',
  /** Thành viên = contact thỏa các điều kiện trong rules (tính lại khi cần). */
  Dynamic = 'dynamic',
}

export type SegmentField =
  | 'total_spent'
  | 'total_orders'
  | 'last_order_days'
  | 'source'
  | 'tag'
  | 'created_days';

export type SegmentOp = 'gte' | 'lte' | 'eq' | 'neq';

export interface SegmentRule {
  field: SegmentField;
  op: SegmentOp;
  value: string | number;
}

/** Nhóm khách: static (chọn tay) hoặc dynamic (theo điều kiện, AND giữa các điều kiện). */
@Entity('segments')
@Check('chk_segments_rules', `("type" = 'dynamic') = ("rules" IS NOT NULL)`)
@Index('idx_segments_seller', ['sellerId'])
export class Segment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ type: 'varchar', length: 255 })
  name!: string;

  @Column({ type: 'enum', enum: SegmentType, enumName: 'segment_type' })
  type!: SegmentType;

  @Column({ type: 'jsonb', nullable: true })
  rules!: SegmentRule[] | null;

  @Column({ name: 'member_count', type: 'int', default: 0 })
  memberCount!: number;

  @Column({ name: 'last_computed_at', type: 'timestamptz', nullable: true })
  lastComputedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity('segment_members')
@Index('idx_segment_members_contact', ['contactId'])
export class SegmentMember {
  @PrimaryColumn({ name: 'segment_id', type: 'uuid' })
  segmentId!: string;

  @PrimaryColumn({ name: 'contact_id', type: 'uuid' })
  contactId!: string;

  @CreateDateColumn({ name: 'added_at', type: 'timestamptz' })
  addedAt!: Date;

  @ManyToOne(() => Segment, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'segment_id',
    foreignKeyConstraintName: 'fk_segment_members_segment',
  })
  segment?: Segment;

  @ManyToOne(() => Contact, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'contact_id',
    foreignKeyConstraintName: 'fk_segment_members_contact',
  })
  contact?: Contact;
}
