import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { money } from '../common/money';
import { Payment } from '../payments/payment.entities';

export enum RefundStatus {
  Pending = 'pending',
  Completed = 'completed',
  Rejected = 'rejected',
}

/** Tài khoản người mua nhận tiền hoàn. */
export interface RefundAccount {
  bankName: string;
  accountNumber: string;
  accountName: string;
}

/**
 * Hoàn tiền một lần thanh toán. Cổng thanh toán không tự hoàn: admin chuyển khoản thủ công
 * rồi ghi nhận ở đây (bank_transfer_ref).
 */
@Entity('refunds')
@Index('idx_refunds_payment', ['paymentId'])
@Check('chk_refunds_amount', `"amount" > 0`)
export class Refund {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'payment_id', type: 'uuid' })
  paymentId!: string;

  @ManyToOne(() => Payment, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'payment_id',
    foreignKeyConstraintName: 'fk_refunds_payment',
  })
  payment?: Payment;

  @Column({ type: 'bigint', transformer: money })
  amount!: number;

  @Column({ type: 'varchar', length: 255 })
  reason!: string;

  @Column({
    type: 'enum',
    enum: RefundStatus,
    enumName: 'refund_status',
    default: RefundStatus.Pending,
  })
  status!: RefundStatus;

  /** Người tạo yêu cầu (người mua hoặc admin). */
  @Column({ name: 'requested_by', type: 'uuid', nullable: true })
  requestedBy!: string | null;

  @Column({ name: 'refund_account', type: 'jsonb', nullable: true })
  refundAccount!: RefundAccount | null;

  @Column({
    name: 'bank_transfer_ref',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  bankTransferRef!: string | null;

  @Column({
    name: 'rejection_reason',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  rejectionReason!: string | null;

  @Column({ name: 'processed_by', type: 'uuid', nullable: true })
  processedBy!: string | null;

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
