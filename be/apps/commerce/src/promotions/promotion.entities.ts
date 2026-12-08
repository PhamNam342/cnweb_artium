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
import { Order } from '../orders/order.entities';

export enum DiscountType {
  Percent = 'percent',
  Fixed = 'fixed',
}

/**
 * Mã giảm giá: của sàn (seller_id NULL, áp cho cả đơn, sàn chịu) hoặc của nghệ sĩ
 * (chỉ áp cho tác phẩm của nghệ sĩ đó, nghệ sĩ chịu). Mã lưu chữ IN HOA.
 */
@Entity('promotions')
@Unique('uq_promotions_code', ['code'])
@Index('idx_promotions_seller_active', ['sellerId', 'isActive'])
@Check(
  'chk_promotions_value',
  `"discount_value" > 0 AND ("discount_type" <> 'percent' OR "discount_value" <= 100)`,
)
@Check('chk_promotions_uses', `"used_count" >= 0 AND "max_uses_per_user" >= 1`)
export class Promotion {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'seller_id', type: 'uuid', nullable: true })
  sellerId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  code!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description!: string | null;

  @Column({
    name: 'discount_type',
    type: 'enum',
    enum: DiscountType,
    enumName: 'discount_type',
  })
  discountType!: DiscountType;

  /** % (1-100) hoặc số tiền VND. */
  @Column({ name: 'discount_value', type: 'bigint', transformer: money })
  discountValue!: number;

  @Column({
    name: 'min_order_amount',
    type: 'bigint',
    default: 0,
    transformer: money,
  })
  minOrderAmount!: number;

  @Column({
    name: 'max_discount_amount',
    type: 'bigint',
    nullable: true,
    transformer: money,
  })
  maxDiscountAmount!: number | null;

  @Column({ name: 'starts_at', type: 'timestamptz' })
  startsAt!: Date;

  @Column({ name: 'ends_at', type: 'timestamptz', nullable: true })
  endsAt!: Date | null;

  @Column({ name: 'max_uses', type: 'int', nullable: true })
  maxUses!: number | null;

  @Column({ name: 'max_uses_per_user', type: 'int', default: 1 })
  maxUsesPerUser!: number;

  @Column({ name: 'used_count', type: 'int', default: 0 })
  usedCount!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** Một lần dùng mã (gắn với đơn). Đơn bị hủy => xóa dòng này, trả lại lượt dùng. */
@Entity('promotion_redemptions')
@Unique('uq_promotion_redemptions_promotion_order', ['promotionId', 'orderId'])
@Index('idx_promotion_redemptions_promotion_user', ['promotionId', 'userId'])
export class PromotionRedemption {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'promotion_id', type: 'uuid' })
  promotionId!: string;

  @ManyToOne(() => Promotion, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'promotion_id',
    foreignKeyConstraintName: 'fk_promotion_redemptions_promotion',
  })
  promotion?: Promotion;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @ManyToOne(() => Order, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'fk_promotion_redemptions_order',
  })
  order?: Order;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'discount_amount', type: 'bigint', transformer: money })
  discountAmount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
