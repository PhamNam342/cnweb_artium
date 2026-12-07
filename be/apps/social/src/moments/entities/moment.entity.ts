import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { MomentArtwork } from './moment-artwork.entity';

export enum MomentMediaType {
  Image = 'image',
  Video = 'video',
}

/** Bài đăng ngắn dạng story: 1 ảnh hoặc 1 video ≤ 60 giây, hiển thị trong feed 24 giờ. */
@Entity('moments')
@Index('idx_moments_user_created', ['userId', 'createdAt'])
@Index('idx_moments_active', ['expiresAt'], { where: 'NOT "is_archived"' })
export class Moment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  caption!: string | null;

  @Column({ name: 'media_url', type: 'varchar', length: 1024 })
  mediaUrl!: string;

  /** public_id trên Cloudinary — để xóa file khi xóa moment. */
  @Column({ name: 'media_public_id', type: 'varchar', length: 255 })
  mediaPublicId!: string;

  @Column({
    name: 'media_type',
    type: 'enum',
    enum: MomentMediaType,
    enumName: 'moment_media_type',
  })
  mediaType!: MomentMediaType;

  /** Ảnh: bản thu nhỏ; video: khung hình đầu. */
  @Column({ name: 'thumbnail_url', type: 'varchar', length: 1024 })
  thumbnailUrl!: string;

  /** Chỉ video (giây). numeric => đọc ra string, đổi sang số trong mapper. */
  @Column({
    name: 'duration_sec',
    type: 'numeric',
    precision: 5,
    scale: 2,
    nullable: true,
  })
  durationSec!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'is_archived', type: 'boolean', default: false })
  isArchived!: boolean;

  @Column({ name: 'view_count', type: 'int', default: 0 })
  viewCount!: number;

  @Column({ name: 'reaction_count', type: 'int', default: 0 })
  reactionCount!: number;

  @Column({ name: 'comment_count', type: 'int', default: 0 })
  commentCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @OneToMany(() => MomentArtwork, (a) => a.moment)
  artworks?: MomentArtwork[];
}
