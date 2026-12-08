import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { money } from '../common/money';

export enum InvoiceStatus {
  Draft = 'draft',
  Sent = 'sent',
  Paid = 'paid',
  Cancelled = 'cancelled',
}

/** Hóa đơn nghệ sĩ gửi khách (bán nhanh ngoài giỏ hàng, commission...). Khách trả qua cổng thanh toán. */
@Entity('invoices')
@Unique('uq_invoices_invoice_number', ['invoiceNumber'])
@Index('idx_invoices_seller_status', ['sellerId', 'status'])
@Index('idx_invoices_buyer', ['buyerId'])
@Check(
  'chk_invoices_amounts',
  `"discount_amount" >= 0 AND "total_amount" >= 0 AND "discount_amount" <= "subtotal_amount"`,
)
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'invoice_number', type: 'varchar', length: 20 })
  invoiceNumber!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  /** Người đã thanh toán (đăng nhập khi trả). */
  @Column({ name: 'buyer_id', type: 'uuid', nullable: true })
  buyerId!: string | null;

  @Column({ name: 'customer_name', type: 'varchar', length: 255 })
  customerName!: string;

  @Column({ name: 'customer_email', type: 'varchar', length: 320 })
  customerEmail!: string;

  @Column({
    type: 'enum',
    enum: InvoiceStatus,
    enumName: 'invoice_status',
    default: InvoiceStatus.Draft,
  })
  status!: InvoiceStatus;

  @Column({ name: 'subtotal_amount', type: 'bigint', transformer: money })
  subtotalAmount!: number;

  @Column({
    name: 'discount_amount',
    type: 'bigint',
    default: 0,
    transformer: money,
  })
  discountAmount!: number;

  @Column({ name: 'total_amount', type: 'bigint', transformer: money })
  totalAmount!: number;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'due_at', type: 'timestamptz', nullable: true })
  dueAt!: Date | null;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => InvoiceItem, (i) => i.invoice)
  items?: InvoiceItem[];
}

@Entity('invoice_items')
@Index('idx_invoice_items_invoice', ['invoiceId'])
@Check('chk_invoice_items_amounts', `"unit_price" >= 0 AND "quantity" > 0`)
export class InvoiceItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId!: string;

  @ManyToOne(() => Invoice, (i) => i.items, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'invoice_id',
    foreignKeyConstraintName: 'fk_invoice_items_invoice',
  })
  invoice?: Invoice;

  /** Tác phẩm của chính nghệ sĩ; NULL nếu là dịch vụ / commission. */
  @Column({ name: 'artwork_id', type: 'uuid', nullable: true })
  artworkId!: string | null;

  @Column({ type: 'varchar', length: 500 })
  description!: string;

  @Column({ name: 'unit_price', type: 'bigint', transformer: money })
  unitPrice!: number;

  @Column({ type: 'int', default: 1 })
  quantity!: number;

  @Column({ name: 'line_total', type: 'bigint', transformer: money })
  lineTotal!: number;
}
