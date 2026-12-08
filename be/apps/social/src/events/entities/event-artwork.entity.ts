import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Event } from './event.entity';

/** Tác phẩm trưng bày tại sự kiện (của chính người tổ chức), theo thứ tự hiển thị. */
@Entity('event_artworks')
export class EventArtwork {
  @PrimaryColumn({ name: 'event_id', type: 'uuid' })
  eventId!: string;

  @PrimaryColumn({ name: 'artwork_id', type: 'uuid' })
  artworkId!: string;

  @Column({ name: 'display_order', type: 'int', default: 0 })
  displayOrder!: number;

  @Column({ name: 'is_featured', type: 'boolean', default: false })
  isFeatured!: boolean;

  @ManyToOne(() => Event, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'event_id',
    foreignKeyConstraintName: 'fk_event_artworks_event',
  })
  event?: Event;
}
