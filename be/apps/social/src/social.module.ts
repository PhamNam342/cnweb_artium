import {
  CommonAuthModule,
  HealthModule,
  ServiceConfigModule,
} from '@app/common';
import { DatabaseModule, OutboxModule } from '@app/database';
import { StorageModule } from '@app/storage';
import { Module } from '@nestjs/common';
import { join } from 'node:path';
import { socialEnvSchema } from './config/social-env';
import { CommentsModule } from './comments/comments.module';
import { ConversationsModule } from './conversations/conversations.module';
import { EventsModule } from './events/events.module';
import { RealtimeModule } from './realtime/realtime.module';
import { ReportsModule } from './reports/reports.module';
import { SocialStatsModule } from './social-stats/social-stats.module';
import { FollowsModule } from './follows/follows.module';
import { MomentsModule } from './moments/moments.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ReactionsModule } from './reactions/reactions.module';
import { SummariesModule } from './summaries/summaries.module';
import { TargetsModule } from './targets/targets.module';

/**
 * Social service: theo dõi, like, bình luận, moments, thông báo, sự kiện.
 * Nền tảng (issue 00): projection user_summaries / artwork_summaries + TargetRegistry.
 * Schema: docs/database/schema-entities.md, mục "Social Service".
 */
@Module({
  imports: [
    ServiceConfigModule.forRoot('social', 3004, socialEnvSchema),
    DatabaseModule.forRoot({
      migrations: [join(__dirname, 'database/migrations/*.{ts,js}')],
    }),
    OutboxModule,
    CommonAuthModule,
    HealthModule,
    StorageModule,
    SummariesModule,
    TargetsModule,
    NotificationsModule,
    CommentsModule,
    ConversationsModule,
    EventsModule,
    RealtimeModule,
    ReportsModule,
    SocialStatsModule,
    FollowsModule,
    MomentsModule,
    ReactionsModule,
  ],
})
export class SocialModule {}
