import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommentsModule } from '../comments/comments.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { Report } from './report.entity';
import {
  AdminReportsController,
  ReportsController,
} from './reports.controller';
import { ReportsService } from './reports.service';

/** Báo cáo vi phạm + kiểm duyệt nội dung cộng đồng. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Report]),
    CommentsModule,
    NotificationsModule,
  ],
  controllers: [ReportsController, AdminReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
