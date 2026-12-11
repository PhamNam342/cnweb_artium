import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Projection tác phẩm từ catalog để chọn vào private view. */
@Entity('artwork_summaries')
@Index('idx_crm_artwork_summaries_seller', ['sellerId'])
export class ArtworkSummary {
  @PrimaryColumn({
    name: 'artwork_id',
    type: 'uuid',
    primaryKeyConstraintName: 'PK_crm_artwork_summaries',
  })
  artworkId!: string;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({
    name: 'cover_image_url',
    type: 'varchar',
    length: 1024,
    nullable: true,
  })
  coverImageUrl!: string | null;

  /** VND; bigint => TypeORM trả về string, đổi sang number ở chỗ dùng. */
  @Column({ type: 'bigint', nullable: true })
  price!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: string;

  @Column({ name: 'is_public', type: 'boolean', default: false })
  isPublic!: boolean;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
