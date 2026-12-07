import { Injectable, OnModuleInit } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  TargetCountField,
  TargetInfo,
  TargetRegistry,
  TargetResolver,
} from '../targets/target-registry';
import { SocialTargetType } from '../targets/social-target-type';
import { Comment } from './comment.entity';

/** Bình luận là đối tượng của like: chủ = tác giả, còn hiển thị khi chưa bị xóa. */
@Injectable()
export class CommentTargetResolver implements TargetResolver, OnModuleInit {
  readonly type = SocialTargetType.Comment;

  constructor(private readonly registry: TargetRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async resolve(m: EntityManager, id: string): Promise<TargetInfo | null> {
    const c = await m.findOne(Comment, { where: { id } });
    return c ? { ownerId: c.userId, visible: c.deletedAt === null } : null;
  }

  async setCount(
    m: EntityManager,
    id: string,
    field: TargetCountField,
    count: number,
  ): Promise<void> {
    if (field !== 'reactions') return;
    await m.update(Comment, { id }, { reactionCount: count });
  }
}
