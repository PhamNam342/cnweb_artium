import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { NotificationsModule } from '../notifications/notifications.module';
import { SummariesModule } from '../summaries/summaries.module';
import { TargetsModule } from '../targets/targets.module';
import { Comment } from './comment.entity';
import { CommentTargetResolver } from './comment-target.resolver';
import { CommentThrottlerGuard } from './comment-throttler.guard';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';

/** Bình luận + trả lời 1 cấp (issue 02). Đăng ký resolver "comment" để like được bình luận. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Comment]),
    SummariesModule,
    TargetsModule,
    NotificationsModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
  ],
  controllers: [CommentsController],
  providers: [CommentsService, CommentTargetResolver, CommentThrottlerGuard],
  exports: [CommentsService],
})
export class CommentsModule {}
