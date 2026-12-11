import { Module } from '@nestjs/common';
import { SellerStatsController } from './seller-stats.controller';
import { SellerStatsService } from './seller-stats.service';

@Module({
  controllers: [SellerStatsController],
  providers: [SellerStatsService],
})
export class SellerStatsModule {}
