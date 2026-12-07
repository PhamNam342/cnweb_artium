import { Check, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/** Quan hệ theo dõi giữa hai người dùng. Khóa chính (follower_id, followee_id) đảm bảo không trùng. */
@Entity('follows')
@Check('chk_follows_not_self', '"follower_id" <> "followee_id"')
@Index('idx_follows_followee', ['followeeId', 'createdAt'])
export class Follow {
  @PrimaryColumn({ name: 'follower_id', type: 'uuid' })
  followerId!: string;

  @PrimaryColumn({ name: 'followee_id', type: 'uuid' })
  followeeId!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
