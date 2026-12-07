import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TargetsModule } from '../targets/targets.module';
import { Reaction } from './reaction.entity';
import { ReactionsController } from './reactions.controller';
import { ReactionsService } from './reactions.service';

/** Like cho tác phẩm, moment, bình luận (issue 01). */
@Module({
  imports: [TypeOrmModule.forFeature([Reaction]), TargetsModule],
  controllers: [ReactionsController],
  providers: [ReactionsService],
})
export class ReactionsModule {}
