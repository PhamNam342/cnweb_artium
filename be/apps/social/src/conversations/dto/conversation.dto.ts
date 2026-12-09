import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ConversationType, MessageType } from '../conversation.entity';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateConversationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;
}

export class AttachmentUploadTicketDto {
  @ApiProperty({ enum: ['image', 'file'] })
  @IsIn(['image', 'file'])
  kind!: 'image' | 'file';

  @ApiProperty({ description: 'Phần mở rộng tệp, ví dụ pdf hoặc jpg' })
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value.trim().toLowerCase().replace(/^\./, '')
      : undefined,
  )
  @IsString()
  @MaxLength(8)
  extension!: string;
}

export class SendAttachmentDto {
  @ApiProperty({
    description: 'public_id từ upload ticket của cuộc trò chuyện',
  })
  @IsString()
  @MaxLength(512)
  publicId!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty()
  @IsString()
  @Length(40, 64)
  signature!: string;

  @ApiProperty({ description: 'Tên tệp hiển thị trong chat' })
  @Transform(trim)
  @IsString()
  @Length(1, 255)
  name!: string;
}

export class ConversationsQueryDto {
  @ApiPropertyOptional({
    description: 'Cursor lấy từ nextCursor của trang trước',
  })
  @IsOptional()
  @IsString()
  cursor?: string;
}

export class MessagesQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  before?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  after?: string;

  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 30;
}

export class SendMessageDto {
  @ApiProperty({
    enum: [
      MessageType.Text,
      MessageType.Image,
      MessageType.File,
      MessageType.ArtworkShare,
    ],
  })
  @IsIn([
    MessageType.Text,
    MessageType.Image,
    MessageType.File,
    MessageType.ArtworkShare,
  ])
  type!:
    | MessageType.Text
    | MessageType.Image
    | MessageType.File
    | MessageType.ArtworkShare;

  @ApiPropertyOptional({ minLength: 1, maxLength: 2000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  content?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  artworkId?: string;

  @ApiPropertyOptional({ type: SendAttachmentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SendAttachmentDto)
  attachment?: SendAttachmentDto;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  replyToId?: string;
}

export class EditMessageDto {
  @ApiProperty({ minLength: 1, maxLength: 2000 })
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  content!: string;
}

export class ReadConversationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  messageId!: string;
}

export class MuteConversationDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'ISO date để tắt đến thời điểm này; null để bật lại',
  })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  until?: string | null;
}

export interface ParticipantView {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  slug: string | null;
}

export interface ArtworkMessageView {
  id: string;
  title: string;
  imageUrl: string;
  price: number | null;
}

export interface MessageAttachmentView {
  kind: 'image' | 'file';
  name: string;
  url: string;
  mimeType: string;
  size: number;
}

export interface ConversationArtworkSuggestion extends ArtworkMessageView {
  reason: 'purchased' | 'liked' | 'shared';
}

export interface ReplyMessageView {
  id: string;
  content: string | null;
  senderName: string;
}

export interface MessageView {
  id: string;
  conversationId: string;
  sender: { id: string; displayName: string; avatarUrl: string | null };
  type: MessageType;
  content: string | null;
  artwork?: ArtworkMessageView;
  attachment?: MessageAttachmentView;
  replyTo?: ReplyMessageView;
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
}

export interface ConversationView {
  id: string;
  type: ConversationType;
  title: string | null;
  otherParticipant: ParticipantView;
  lastMessage: Pick<
    MessageView,
    'id' | 'sender' | 'type' | 'content' | 'createdAt' | 'deleted'
  > | null;
  unreadCount: number;
  mutedUntil: string | null;
  lastMessageAt: string | null;
  createdAt: string;
}

export interface ConversationsPage {
  items: ConversationView[];
  nextCursor: string | null;
}

export interface MessagesPage {
  items: MessageView[];
  nextBefore: string | null;
}
