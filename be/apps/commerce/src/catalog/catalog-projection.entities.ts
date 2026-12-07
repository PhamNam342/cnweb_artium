import { Column, Entity, PrimaryColumn } from 'typeorm';
import { money } from '../common/money';

/**
 * PROJECTION từ catalog (catalog.artwork.*): giá, tồn kho, trạng thái để hiển thị giỏ hàng
 * và kiểm tra trước khi đặt. Nơi quyết định cuối cùng vẫn là catalog (giữ hàng khi đặt).
 */
@Entity('artwork_summaries')
export class ArtworkSummary {
  @PrimaryColumn({ name: 'artwork_id', type: 'uuid' })
  artworkId!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ type: 'varchar', length: 100 })
  title!: string;

  @Column({
    name: 'cover_image_url',
    type: 'varchar',
    length: 1024,
    nullable: true,
  })
  coverImageUrl!: string | null;

  /** for_sale | inquire | display_only | sold */
  @Column({ name: 'listing_type', type: 'varchar', length: 20 })
  listingType!: string;

  /** draft | published | sold_out | archived */
  @Column({ type: 'varchar', length: 20 })
  status!: string;

  @Column({ type: 'bigint', nullable: true, transformer: money })
  price!: number | null;

  @Column({ name: 'quantity_available', type: 'int' })
  quantityAvailable!: number;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

/** PROJECTION từ identity (seller_profile.upserted): tên nghệ sĩ để nhóm giỏ hàng / đơn. */
@Entity('seller_summaries')
export class SellerSummary {
  @PrimaryColumn({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ name: 'display_name', type: 'varchar', length: 255 })
  displayName!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  slug!: string | null;

  @Column({ name: 'avatar_url', type: 'varchar', length: 1024, nullable: true })
  avatarUrl!: string | null;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
