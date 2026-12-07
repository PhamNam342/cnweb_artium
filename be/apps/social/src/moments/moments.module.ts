import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SummariesModule } from '../summaries/summaries.module';
import { MomentArtwork } from './entities/moment-artwork.entity';
import { Moment } from './entities/moment.entity';
import { MomentMapper } from './moment.mapper';
import { MomentsController } from './moments.controller';
import { MomentsService } from './moments.service';

@Module({
  imports: [TypeOrmModule.forFeature([Moment, MomentArtwork]), SummariesModule],
  controllers: [MomentsController],
  providers: [MomentsService, MomentMapper],
  exports: [MomentsService, MomentMapper],
})
export class MomentsModule {}
