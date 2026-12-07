import { Injectable, OnModuleInit } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { SocialTargetType } from '../targets/social-target-type';
import {
  TargetCountField,
  TargetInfo,
  TargetRegistry,
  TargetResolver,
} from '../targets/target-registry';
import { Moment } from './entities/moment.entity';

/**
 * Moment là đối tượng của like / bình luận (feed moments).
 * Thấy được khi chưa lưu trữ và chưa hết hạn; chủ moment vẫn thấy moment hết hạn của mình.
 */
@Injectable()
export class MomentTargetResolver implements TargetResolver, OnModuleInit {
  readonly type = SocialTargetType.Moment;

  constructor(private readonly registry: TargetRegistry) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async resolve(
    m: EntityManager,
    id: string,
    viewerId?: string,
  ): Promise<TargetInfo | null> {
    const mo = await m.findOne(Moment, { where: { id } });
    if (!mo) return null;
    const active = !mo.isArchived && mo.expiresAt.getTime() > Date.now();
    return {
      ownerId: mo.userId,
      visible: active || (!mo.isArchived && viewerId === mo.userId),
    };
  }

  async setCount(
    m: EntityManager,
    id: string,
    field: TargetCountField,
    count: number,
  ): Promise<void> {
    await m.update(
      Moment,
      { id },
      field === 'reactions'
        ? { reactionCount: count }
        : { commentCount: count },
    );
  }
}
