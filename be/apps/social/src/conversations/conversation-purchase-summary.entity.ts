import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Bản chiếu các tác phẩm đã mua để gợi ý trong chat mà không đọc chéo commerce_db. */
@Entity('conversation_purchase_summaries')
@Index('idx_conversation_purchases_buyer_seller_date', [
  'buyerId',
  'sellerId',
  'purchasedAt',
])
export class ConversationPurchaseSummary {
  @PrimaryColumn({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @PrimaryColumn({ name: 'artwork_id', type: 'uuid' })
  artworkId!: string;

  @Column({ name: 'buyer_id', type: 'uuid' })
  buyerId!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ name: 'purchased_at', type: 'timestamptz' })
  purchasedAt!: Date;
}
