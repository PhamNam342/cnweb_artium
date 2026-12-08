import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SummariesModule } from '../summaries/summaries.module';
import { CatalogNotificationsConsumer } from './catalog-notifications.consumer';
import { CommerceNotificationsConsumer } from './commerce-notifications.consumer';
import { Notification } from './notification.entity';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [TypeOrmModule.forFeature([Notification]), SummariesModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    CommerceNotificationsConsumer,
    CatalogNotificationsConsumer,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
