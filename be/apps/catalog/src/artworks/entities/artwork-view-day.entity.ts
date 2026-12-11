import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Artwork } from './artwork.entity';

/** Số lượt xem trang tác phẩm theo ngày (giờ Việt Nam) — không tính chủ tác phẩm. */
@Entity('artwork_view_days')
@Index('idx_artwork_view_days_seller_day', ['sellerId', 'day'])
export class ArtworkViewDay {
  @PrimaryColumn({ name: 'artwork_id', type: 'uuid' })
  artworkId!: string;

  @PrimaryColumn({ type: 'date' })
  day!: string;

  @ManyToOne(() => Artwork, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'artwork_id',
    foreignKeyConstraintName: 'fk_artwork_view_days_artwork',
  })
  artwork?: Artwork;

  @Column({ name: 'seller_id', type: 'uuid' })
  sellerId!: string;

  @Column({ type: 'int', default: 0 })
  views!: number;
}
