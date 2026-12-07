import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { SocialTargetType } from '../targets/social-target-type';

/** Một lượt like ("tym"). target_owner_id lấy từ TargetRegistry, không nhận từ client. */
@Entity('reactions')
@Unique('uq_reactions_user_target', ['userId', 'targetType', 'targetId'])
@Index('idx_reactions_target', ['targetType', 'targetId'])
export class Reaction {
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

  @Column({ name: 'target_owner_id', type: 'uuid' })
  targetOwnerId!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
