import { Module } from '@nestjs/common';
import { SocialStatsController } from './social-stats.controller';
import { SocialStatsService } from './social-stats.service';

@Module({
  controllers: [SocialStatsController],
  providers: [SocialStatsService],
})
export class SocialStatsModule {}
