import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Moment } from './moment.entity';

/** Tác phẩm gắn kèm moment (tối đa 5, theo thứ tự người đăng chọn). */
@Entity('moment_artworks')
export class MomentArtwork {
  @PrimaryColumn({ name: 'moment_id', type: 'uuid' })
  momentId!: string;

  @PrimaryColumn({ name: 'artwork_id', type: 'uuid' })
  artworkId!: string;

  @Column({ name: 'display_order', type: 'smallint' })
  displayOrder!: number;

  @ManyToOne(() => Moment, (m) => m.artworks, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'moment_id',
    foreignKeyConstraintName: 'fk_moment_artworks_moment',
  })
  moment?: Moment;
}
