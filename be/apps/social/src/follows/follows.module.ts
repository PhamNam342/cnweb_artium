import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsModule } from '../notifications/notifications.module';
import { SummariesModule } from '../summaries/summaries.module';
import { FollowThrottlerGuard } from './follow-throttler.guard';
import { Follow } from './follow.entity';
import { FollowsController } from './follows.controller';
import { FollowsService } from './follows.service';

/** Theo dõi người dùng (issue 03). Export FollowsService để feed moment (#05) dùng lại. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Follow]),
    SummariesModule,
    NotificationsModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
  ],
  controllers: [FollowsController],
  providers: [FollowsService, FollowThrottlerGuard],
  exports: [FollowsService],
})
export class FollowsModule {}
