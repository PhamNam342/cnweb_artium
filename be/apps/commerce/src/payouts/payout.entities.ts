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
  UpdateDateColumn,
} from 'typeorm';
import { money } from '../common/money';
import { Invoice } from '../invoices/invoice.entities';
import { SellerOrder } from '../orders/order.entities';

export enum PayoutStatus {
  Pending = 'pending',
  Processing = 'processing',
  Paid = 'paid',
  Failed = 'failed',
}

/** Tài khoản ngân hàng nhận tiền của nghệ sĩ (mã BIN theo chuẩn VietQR). */
@Entity('seller_payout_accounts')
@Unique('uq_seller_payout_accounts_seller', ['sellerId'])
export class SellerPayoutAccount {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ name: 'bank_bin', type: 'varchar', length: 10 })
  bankBin!: string;

  @Column({ name: 'bank_name', type: 'varchar', length: 255 })
  bankName!: string;

  @Column({ name: 'account_number', type: 'varchar', length: 32 })
  accountNumber!: string;

  @Column({ name: 'account_name', type: 'varchar', length: 255 })
  accountName!: string;

  @Column({ name: 'is_verified', type: 'boolean', default: false })
  isVerified!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** Một lần rút tiền của nghệ sĩ: gom các đơn bán / hóa đơn đủ điều kiện. Admin chuyển khoản thủ công. */
@Entity('payouts')
@Index('idx_payouts_seller_status', ['sellerId', 'status'])
@Check('chk_payouts_amount', `"amount" > 0`)
export class Payout {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ name: 'payout_account_id', type: 'uuid' })
  payoutAccountId!: string;

  @ManyToOne(() => SellerPayoutAccount, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'payout_account_id',
    foreignKeyConstraintName: 'fk_payouts_account',
  })
  payoutAccount?: SellerPayoutAccount;

  @Column({ type: 'bigint', transformer: money })
  amount!: number;

  @Column({
    type: 'enum',
    enum: PayoutStatus,
    enumName: 'payout_status',
    default: PayoutStatus.Pending,
  })
  status!: PayoutStatus;

  @Column({
    name: 'transfer_reference',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  transferReference!: string | null;

  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  failureReason!: string | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** Đối soát: mỗi đơn bán / hóa đơn chỉ được chi trả đúng một lần. */
@Entity('payout_items')
@Unique('uq_payout_items_seller_order', ['sellerOrderId'])
@Unique('uq_payout_items_invoice', ['invoiceId'])
@Index('idx_payout_items_payout', ['payoutId'])
@Check(
  'chk_payout_items_one_source',
  `("seller_order_id" IS NULL) <> ("invoice_id" IS NULL)`,
)
export class PayoutItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'payout_id', type: 'uuid' })
  payoutId!: string;

  @ManyToOne(() => Payout, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'payout_id',
    foreignKeyConstraintName: 'fk_payout_items_payout',
  })
  payout?: Payout;

  @Column({ name: 'seller_order_id', type: 'uuid', nullable: true })
  sellerOrderId!: string | null;

  @ManyToOne(() => SellerOrder, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'seller_order_id',
    foreignKeyConstraintName: 'fk_payout_items_seller_order',
  })
  sellerOrder?: SellerOrder;

  @Column({ name: 'invoice_id', type: 'uuid', nullable: true })
  invoiceId!: string | null;

  @ManyToOne(() => Invoice, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'invoice_id',
    foreignKeyConstraintName: 'fk_payout_items_invoice',
  })
  invoice?: Invoice;

  @Column({ type: 'bigint', transformer: money })
  amount!: number;
}
