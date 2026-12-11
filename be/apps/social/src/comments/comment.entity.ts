import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { SocialTargetType } from '../targets/social-target-type';

/** Bình luận của mọi đối tượng. Trả lời 1 cấp: parent_id luôn trỏ vào câu gốc. */
@Entity('comments')
@Index('idx_comments_target', ['targetType', 'targetId', 'createdAt'])
@Index('idx_comments_parent', ['parentId'])
@Check('chk_comments_content', `char_length("content") BETWEEN 1 AND 1000`)
export class Comment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({
    name: 'target_type',
    type: 'enum',
    enum: SocialTargetType,
    enumName: 'social_target_type',
  })
  targetType!: SocialTargetType;

  @Column({ name: 'target_id', type: 'uuid' })
  targetId!: string;

  /** Chủ đối tượng (chủ tác phẩm, người đăng moment): được xóa bình luận của người khác. */
  @Column({ name: 'target_owner_id', type: 'uuid' })
  targetOwnerId!: string;

  @Column({ name: 'parent_id', type: 'uuid', nullable: true })
  parentId!: string | null;

  /** Khai báo để TypeORM biết khóa ngoại có sẵn trong DB (xóa câu gốc => xóa luôn các trả lời). */
  @ManyToOne(() => Comment, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  @JoinColumn({
    name: 'parent_id',
    foreignKeyConstraintName: 'FK_comments_parent',
  })
  parent?: Comment | null;

  @Column({ type: 'text' })
  content!: string;

  @Column({ name: 'reaction_count', type: 'int', default: 0 })
  reactionCount!: number;

  @Column({ name: 'reply_count', type: 'int', default: 0 })
  replyCount!: number;

  @Column({ name: 'edited_at', type: 'timestamptz', nullable: true })
  editedAt!: Date | null;

  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;

  /** Bị quản trị viên gỡ (kèm deleted_at). */
  @Column({ name: 'moderated_at', type: 'timestamptz', nullable: true })
  moderatedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
