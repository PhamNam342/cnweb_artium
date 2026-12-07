import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SummariesModule } from '../summaries/summaries.module';
import { TargetsModule } from '../targets/targets.module';
import { MomentArtwork } from './entities/moment-artwork.entity';
import { Moment } from './entities/moment.entity';
import { MomentTargetResolver } from './moment-target.resolver';
import { MomentMapper } from './moment.mapper';
import { MomentsController } from './moments.controller';
import { MomentsService } from './moments.service';

/** Moments + đăng ký resolver "moment" để like / bình luận được moment trong feed. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Moment, MomentArtwork]),
    SummariesModule,
    TargetsModule,
  ],
  controllers: [MomentsController],
  providers: [MomentsService, MomentMapper, MomentTargetResolver],
  exports: [MomentsService, MomentMapper],
})
export class MomentsModule {}
