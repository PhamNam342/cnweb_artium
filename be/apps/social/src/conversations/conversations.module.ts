import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StorageModule } from '@app/storage';
import { NotificationsModule } from '../notifications/notifications.module';
import { SummariesModule } from '../summaries/summaries.module';
import {
  Conversation,
  ConversationParticipant,
  Message,
} from './conversation.entity';
import { ConversationsController } from './conversations.controller';
import { ConversationsService } from './conversations.service';
import { MessageThrottlerGuard } from './message-throttler.guard';

@Module({
  imports: [
    TypeOrmModule.forFeature([Conversation, ConversationParticipant, Message]),
    SummariesModule,
    NotificationsModule,
    StorageModule,
    ThrottlerModule.forRoot([{ ttl: 10_000, limit: 20 }]),
  ],
  controllers: [ConversationsController],
  providers: [ConversationsService, MessageThrottlerGuard],
})
export class ConversationsModule {}
