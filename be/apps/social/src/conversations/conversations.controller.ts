import { CurrentUser } from '@app/common';
import type { AuthUser } from '@app/common';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { MessageThrottlerGuard } from './message-throttler.guard';
import {
  ConversationsQueryDto,
  AttachmentUploadTicketDto,
  CreateConversationDto,
  EditMessageDto,
  MessagesQueryDto,
  MuteConversationDto,
  ReadConversationDto,
  SendMessageDto,
} from './dto/conversation.dto';
import { ConversationsService } from './conversations.service';

const SEND_LIMIT = { default: { limit: 20, ttl: 10_000 } };

@ApiTags('conversations')
@ApiBearerAuth()
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() q: ConversationsQueryDto) {
    return this.conversations.list(user, q.cursor);
  }

  @Post()
  @HttpCode(200)
  async open(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateConversationDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.conversations.open(user, dto.userId);
    response.status(result.created ? 201 : 200);
    return result.conversation;
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthUser) {
    return this.conversations.unreadCount(user);
  }

  @Post(':id/upload-ticket')
  @HttpCode(200)
  uploadTicket(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachmentUploadTicketDto,
  ) {
    return this.conversations.uploadTicket(user, id, dto);
  }

  @Get(':id/artwork-suggestions')
  artworkSuggestions(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.conversations.artworkSuggestions(user, id);
  }

  @Get(':id/messages')
  listMessages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: MessagesQueryDto,
  ) {
    return this.conversations.listMessages(user, id, q);
  }

  @Post(':id/messages')
  @UseGuards(MessageThrottlerGuard)
  @Throttle(SEND_LIMIT)
  sendMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.conversations.sendMessage(user, id, dto);
  }

  @Post(':id/read')
  @HttpCode(200)
  markRead(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReadConversationDto,
  ) {
    return this.conversations.markRead(user, id, dto.messageId);
  }

  @Patch(':id/mute')
  mute(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MuteConversationDto,
  ) {
    return this.conversations.mute(user, id, dto.until ?? null);
  }

  @Patch(':id/messages/:msgId')
  editMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('msgId', ParseUUIDPipe) msgId: string,
    @Body() dto: EditMessageDto,
  ) {
    return this.conversations.editMessage(user, id, msgId, dto.content);
  }

  @Delete(':id/messages/:msgId')
  removeMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('msgId', ParseUUIDPipe) msgId: string,
  ) {
    return this.conversations.removeMessage(user, id, msgId);
  }

  @Get(':id')
  detail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.conversations.detail(user, id);
  }
}
