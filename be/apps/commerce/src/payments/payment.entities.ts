import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { money } from '../common/money';

export enum PaymentStatus {
  Pending = 'pending',
  Paid = 'paid',
  Cancelled = 'cancelled',
  Expired = 'expired',
  Failed = 'failed',
}

/** Cổng thanh toán của một lần thanh toán. */
export enum PaymentProvider {
  PayOs = 'payos',
  Vnpay = 'vnpay',
  Mock = 'mock',
}

export enum WebhookStatus {
  Received = 'received',
  Processed = 'processed',
  Ignored = 'ignored',
  Failed = 'failed',
}

/**
 * Một lần tạo link thanh toán cho đơn (sau này cả hóa đơn: invoice_id), qua PayOS / VNPay / giả lập.
 * order_code là số nguyên lấy từ sequence: orderCode của PayOS, vnp_TxnRef của VNPay.
 */
@Entity('payments')
@Unique('uq_payments_order_code', ['orderCode'])
@Unique('uq_payments_payos_payment_link_id', ['payosPaymentLinkId'])
@Index('idx_payments_order', ['orderId'])
@Index('idx_payments_invoice', ['invoiceId'])
@Index('idx_payments_status_expires', ['status', 'expiresAt'])
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid', nullable: true })
  orderId!: string | null;

  /** Hóa đơn bán nhanh (chưa làm) — chưa có FK. */
  @Column({ name: 'invoice_id', type: 'uuid', nullable: true })
  invoiceId!: string | null;

  @Column({
    type: 'enum',
    enum: PaymentProvider,
    enumName: 'payment_provider',
  })
  provider!: PaymentProvider;

  @Column({ name: 'order_code', type: 'bigint', transformer: money })
  orderCode!: number;

  /** Chỉ PayOS. */
  @Column({
    name: 'payos_payment_link_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  payosPaymentLinkId!: string | null;

  @Column({
    name: 'checkout_url',
    type: 'varchar',
    length: 1024,
    nullable: true,
  })
  checkoutUrl!: string | null;

  @Column({ name: 'qr_code', type: 'text', nullable: true })
  qrCode!: string | null;

  @Column({ type: 'bigint', transformer: money })
  amount!: number;

  /** Nội dung chuyển khoản; PayOS giới hạn 25 ký tự. */
  @Column({ type: 'varchar', length: 25 })
  description!: string;

  @Column({
    type: 'enum',
    enum: PaymentStatus,
    enumName: 'payment_status',
    default: PaymentStatus.Pending,
  })
  status!: PaymentStatus;

  @Column({
    name: 'transaction_reference',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  transactionReference!: string | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** Log mọi thông báo kết quả đã kiểm chữ ký (webhook PayOS, IPN / return VNPay) — để đối soát và không xử lý trùng. */
@Entity('payment_webhook_events')
@Unique('uq_payment_webhook_events_payload_hash', ['payloadHash'])
@Index('idx_payment_webhook_events_order_code', ['orderCode'])
export class PaymentWebhookEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'enum',
    enum: PaymentProvider,
    enumName: 'payment_provider',
  })
  provider!: PaymentProvider;

  @Column({ name: 'order_code', type: 'bigint', transformer: money })
  orderCode!: number;

  @Column({ name: 'payload_hash', type: 'char', length: 64 })
  payloadHash!: string;

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  @Column({
    type: 'enum',
    enum: WebhookStatus,
    enumName: 'webhook_status',
    default: WebhookStatus.Received,
  })
  status!: WebhookStatus;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @CreateDateColumn({ name: 'received_at', type: 'timestamptz' })
  receivedAt!: Date;

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt!: Date | null;
}
