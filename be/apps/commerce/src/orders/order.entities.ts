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

export enum OrderStatus {
  PendingPayment = 'pending_payment',
  Paid = 'paid',
  Completed = 'completed',
  Cancelled = 'cancelled',
  Refunded = 'refunded',
}

export enum SellerOrderStatus {
  Pending = 'pending',
  Confirmed = 'confirmed',
  Shipped = 'shipped',
  Delivered = 'delivered',
  Cancelled = 'cancelled',
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  ward?: string | null;
  district?: string | null;
  province: string;
}

/** Đơn của người mua = 1 lần thanh toán PayOS. Giao hàng tách theo nghệ sĩ ở seller_orders. */
@Entity('orders')
@Unique('uq_orders_order_number', ['orderNumber'])
@Index('idx_orders_buyer_created', ['buyerId', 'createdAt'])
@Index('idx_orders_status_expires', ['status', 'paymentExpiresAt'])
@Check('chk_orders_amounts', `"subtotal_amount" >= 0 AND "total_amount" >= 0`)
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_number', type: 'varchar', length: 20 })
  orderNumber!: string;

  @Column({ name: 'buyer_id', type: 'uuid' })
  buyerId!: string;

  @Column({
    type: 'enum',
    enum: OrderStatus,
    enumName: 'order_status',
    default: OrderStatus.PendingPayment,
  })
  status!: OrderStatus;

  @Column({ name: 'subtotal_amount', type: 'bigint', transformer: money })
  subtotalAmount!: number;

  @Column({
    name: 'discount_amount',
    type: 'bigint',
    default: 0,
    transformer: money,
  })
  discountAmount!: number;

  @Column({
    name: 'shipping_amount',
    type: 'bigint',
    default: 0,
    transformer: money,
  })
  shippingAmount!: number;

  @Column({ name: 'total_amount', type: 'bigint', transformer: money })
  totalAmount!: number;

  @Column({
    name: 'promotion_code',
    type: 'varchar',
    length: 32,
    nullable: true,
  })
  promotionCode!: string | null;

  @Column({ name: 'shipping_address', type: 'jsonb' })
  shippingAddress!: ShippingAddress;

  @Column({ name: 'buyer_note', type: 'text', nullable: true })
  buyerNote!: string | null;

  @Column({ name: 'payment_expires_at', type: 'timestamptz' })
  paymentExpiresAt!: Date;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    name: 'cancel_reason',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  cancelReason!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => SellerOrder, (s) => s.order)
  sellerOrders?: SellerOrder[];

  @OneToMany(() => OrderItem, (i) => i.order)
  items?: OrderItem[];
}

/** Phần đơn của từng nghệ sĩ: mỗi người tự giao hàng, cập nhật vận đơn riêng. */
@Entity('seller_orders')
@Unique('uq_seller_orders_order_seller', ['orderId', 'sellerId'])
@Index('idx_seller_orders_seller_status_created', [
  'sellerId',
  'status',
  'createdAt',
])
export class SellerOrder {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @ManyToOne(() => Order, (o) => o.sellerOrders, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'fk_seller_orders_order',
  })
  order?: Order;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({
    type: 'enum',
    enum: SellerOrderStatus,
    enumName: 'seller_order_status',
    default: SellerOrderStatus.Pending,
  })
  status!: SellerOrderStatus;

  @Column({ name: 'subtotal_amount', type: 'bigint', transformer: money })
  subtotalAmount!: number;

  @Column({
    name: 'shipping_amount',
    type: 'bigint',
    default: 0,
    transformer: money,
  })
  shippingAmount!: number;

  @Column({
    name: 'platform_fee_amount',
    type: 'bigint',
    default: 0,
    transformer: money,
  })
  platformFeeAmount!: number;

  @Column({ name: 'seller_net_amount', type: 'bigint', transformer: money })
  sellerNetAmount!: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  carrier!: string | null;

  @Column({
    name: 'tracking_number',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  trackingNumber!: string | null;

  @Column({ name: 'shipped_at', type: 'timestamptz', nullable: true })
  shippedAt!: Date | null;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => OrderItem, (i) => i.sellerOrder)
  items?: OrderItem[];
}

/** Ảnh chụp tác phẩm lúc mua (không đổi về sau). */
@Entity('order_items')
@Index('idx_order_items_order', ['orderId'])
@Index('idx_order_items_seller_order', ['sellerOrderId'])
@Index('idx_order_items_artwork', ['artworkId'])
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @ManyToOne(() => Order, (o) => o.items, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'fk_order_items_order',
  })
  order?: Order;

  @Column({ name: 'seller_order_id', type: 'uuid' })
  sellerOrderId!: string;

  @ManyToOne(() => SellerOrder, (s) => s.items, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'seller_order_id',
    foreignKeyConstraintName: 'fk_order_items_seller_order',
  })
  sellerOrder?: SellerOrder;

  @Column({ name: 'artwork_id', type: 'uuid' })
  artworkId!: string;

  @Column({ name: 'artwork_title', type: 'varchar', length: 255 })
  artworkTitle!: string;

  @Column({
    name: 'artwork_image_url',
    type: 'varchar',
    length: 1024,
    nullable: true,
  })
  artworkImageUrl!: string | null;

  @Column({ name: 'unit_price', type: 'bigint', transformer: money })
  unitPrice!: number;

  @Column({ type: 'int' })
  quantity!: number;

  @Column({ name: 'line_total', type: 'bigint', transformer: money })
  lineTotal!: number;
}
