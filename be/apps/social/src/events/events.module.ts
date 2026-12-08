import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsModule } from '../notifications/notifications.module';
import { SummariesModule } from '../summaries/summaries.module';
import { EventArtwork } from './entities/event-artwork.entity';
import { EventRegistration } from './entities/event-registration.entity';
import { Event } from './entities/event.entity';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

/** Sự kiện: nghệ sĩ tổ chức, người dùng đăng ký (giới hạn chỗ + danh sách chờ), tác phẩm trưng bày. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Event, EventRegistration, EventArtwork]),
    SummariesModule,
    NotificationsModule,
  ],
  controllers: [EventsController],
  providers: [EventsService],
})
export class EventsModule {}
