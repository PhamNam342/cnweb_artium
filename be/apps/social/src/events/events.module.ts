import { MailService } from '@app/mail';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsModule } from '../notifications/notifications.module';
import { SummariesModule } from '../summaries/summaries.module';
import { EventInvite } from './entities/event-invite.entity';
import { EventArtwork } from './entities/event-artwork.entity';
import { EventRegistration } from './entities/event-registration.entity';
import { Event } from './entities/event.entity';
import { EventsController } from './events.controller';
import { EventInvitesService } from './event-invites.service';
import { EventsService } from './events.service';

/**
 * Sự kiện: nghệ sĩ tổ chức, người dùng đăng ký (giới hạn chỗ + danh sách chờ), tác phẩm trưng bày,
 * mời khách qua email + phản hồi RSVP.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Event,
      EventRegistration,
      EventArtwork,
      EventInvite,
    ]),
    SummariesModule,
    NotificationsModule,
  ],
  controllers: [EventsController],
  providers: [EventsService, EventInvitesService, MailService],
})
export class EventsModule {}
