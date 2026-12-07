import { Module } from '@nestjs/common';
import { SocialCountsConsumer } from './social-counts.consumer';

@Module({
  providers: [SocialCountsConsumer],
  exports: [SocialCountsConsumer],
})
export class SocialCountsModule {}
