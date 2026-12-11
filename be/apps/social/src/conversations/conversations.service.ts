import { InquiryStartedPayload, SocialEvents } from '@app/contracts';
import { OutboxService } from '@app/database';
import { UserRole } from '@app/common';
import type { AuthUser } from '@app/common';
import {
  ALLOWED_IMAGE_FORMATS,
  ALLOWED_RAW_FORMATS,
  CloudinaryService,
  MediaResourceType,
  UploadTicket,
} from '@app/storage';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { NotificationTypes } from '../notifications/notification.entity';
import { publishToConversation } from '../realtime/realtime-events';
import { NotificationsService } from '../notifications/notifications.service';
import { ArtworkSummary } from '../summaries/artwork-summary.entity';
import { UserSummary } from '../summaries/user-summary.entity';
import {
  ConversationParticipant,
  ConversationType,
  Message,
  MessageType,
  ParticipantRole,
} from './conversation.entity';
import {
  ArtworkMessageView,
  AttachmentUploadTicketDto,
  ConversationArtworkSuggestion,
  ConversationView,
  ConversationsPage,
  MessageView,
  MessageAttachmentView,
  MessagesPage,
  MessagesQueryDto,
  ReplyMessageView,
} from './dto/conversation.dto';

const CONVERSATION_NOT_FOUND = 'Không tìm thấy hội thoại';
const MESSAGE_NOT_FOUND = 'Không tìm thấy tin nhắn';
const FALLBACK_NAME = 'Người dùng Artium';
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const LIST_LIMIT = 30;
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

const FILE_MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv',
  txt: 'text/plain',
  rtf: 'application/rtf',
  zip: 'application/zip',
};

interface RawMessage {
  id: string;
  conversationId: string;
  senderId: string;
  type: MessageType;
  content: string | null;
  attachments: Record<string, unknown> | unknown[];
  replyToId: string | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  senderName: string | null;
  senderAvatarUrl: string | null;
  artworkId: string | null;
  artworkTitle: string | null;
  artworkImageUrl: string | null;
  artworkPrice: number | string | null;
  replyContent: string | null;
  replyDeletedAt: Date | null;
  replySenderName: string | null;
}

interface RawConversation {
  id: string;
  type: ConversationType;
  title: string | null;
  createdAt: Date;
  lastMessageAt: Date | null;
  sortAt: Date;
  createdAtExact: string;
  sortAtExact: string;
  otherUserId: string;
  otherName: string | null;
  otherAvatarUrl: string | null;
  otherSlug: string | null;
  mutedUntil: Date | null;
  unreadCount: number | string;
  lastMessageId: string | null;
  lastMessageSenderId: string | null;
  lastMessageSenderName: string | null;
  lastMessageSenderAvatarUrl: string | null;
  lastMessageType: MessageType | null;
  lastMessageContent: string | null;
  lastMessageDeletedAt: Date | null;
  lastMessageCreatedAt: Date | null;
  hasLastMessage: boolean;
}

@Injectable()
export class ConversationsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly cloudinary: CloudinaryService,
    private readonly notifications: NotificationsService,
    private readonly outbox: OutboxService,
  ) {}

  async uploadTicket(
    user: AuthUser,
    conversationId: string,
    dto: AttachmentUploadTicketDto,
  ): Promise<UploadTicket & { maxBytes: number }> {
    await this.requireParticipant(this.ds.manager, conversationId, user.id);
    const image = dto.kind === 'image';
    const allowed = image ? ALLOWED_IMAGE_FORMATS : ALLOWED_RAW_FORMATS;
    if (!allowed.includes(dto.extension)) {
      throw new BadRequestException('Định dạng tệp không được hỗ trợ');
    }
    return {
      ...this.cloudinary.createUploadTicket(
        this.cloudinary.folderFor('messages', user.id),
        1,
        image ? 'image' : 'raw',
        image ? undefined : dto.extension,
      ),
      maxBytes: MAX_ATTACHMENT_BYTES,
    };
  }

  async open(
    user: AuthUser,
    otherUserId: string,
  ): Promise<{ conversation: ConversationView; created: boolean }> {
    if (user.id === otherUserId) {
      throw new BadRequestException(
        'Không thể bắt đầu hội thoại với chính mình',
      );
    }
    const [first, second] = [user.id, otherUserId].sort();
    const directKey = `${first}:${second}`;

    return this.ds.transaction(async (manager) => {
      const other = await manager.findOneBy(UserSummary, {
        userId: otherUserId,
      });
      if (!other) throw new NotFoundException('Không tìm thấy người dùng');

      const inserted = await manager.query<{ id: string }[]>(
        `INSERT INTO conversations (type, direct_key, created_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (direct_key) DO NOTHING
         RETURNING id`,
        [ConversationType.Direct, directKey, user.id],
      );
      const id =
        inserted[0]?.id ??
        (
          await manager.query<{ id: string }[]>(
            `SELECT id FROM conversations WHERE direct_key = $1`,
            [directKey],
          )
        )[0]?.id;
      if (!id) throw new NotFoundException(CONVERSATION_NOT_FOUND);

      await manager.query(
        `INSERT INTO conversation_participants (conversation_id, user_id, role)
         VALUES ($1, $2, $3), ($1, $4, $3)
         ON CONFLICT (conversation_id, user_id) DO NOTHING`,
        [id, first, ParticipantRole.Member, second],
      );
      // CRM: người dùng mở hội thoại mới với một nghệ sĩ => thêm vào danh bạ nghệ sĩ
      if (inserted.length > 0 && other.sellerSlug) {
        await this.outbox.enqueue(manager, {
          aggregateType: 'Conversation',
          aggregateId: id,
          type: SocialEvents.InquiryStarted,
          payload: {
            conversationId: id,
            sellerId: otherUserId,
            userId: user.id,
          } satisfies InquiryStartedPayload,
        });
      }
      const conversation = await this.conversationView(manager, id, user.id);
      return { conversation, created: inserted.length > 0 };
    });
  }

  async list(user: AuthUser, cursor?: string): Promise<ConversationsPage> {
    const decoded = cursor ? this.decodeConversationCursor(cursor) : null;
    const rows = await this.ds.query<RawConversation[]>(
      `SELECT c.id, c.type, c.title, c.created_at AS "createdAt",
              c.last_message_at AS "lastMessageAt",
              COALESCE(c.last_message_at, c.created_at) AS "sortAt",
              to_char(c.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.USOF') AS "createdAtExact",
              to_char(COALESCE(c.last_message_at, c.created_at), 'YYYY-MM-DD"T"HH24:MI:SS.USOF') AS "sortAtExact",
              other.user_id AS "otherUserId", u.full_name AS "otherName",
              u.avatar_url AS "otherAvatarUrl", u.seller_slug AS "otherSlug",
              mine.muted_until AS "mutedUntil",
              (
                SELECT COUNT(*)::int
                FROM messages unread
                LEFT JOIN messages last_read ON last_read.id = mine.last_read_message_id
                WHERE unread.conversation_id = c.id
                  AND unread.sender_id <> $1
                  AND unread.deleted_at IS NULL
                  AND (last_read.id IS NULL OR (unread.created_at, unread.id) > (last_read.created_at, last_read.id))
              ) AS "unreadCount",
              latest.id AS "lastMessageId", latest.sender_id AS "lastMessageSenderId",
              latest_sender.full_name AS "lastMessageSenderName",
              latest_sender.avatar_url AS "lastMessageSenderAvatarUrl",
              latest.type AS "lastMessageType",
              CASE WHEN latest.deleted_at IS NULL THEN latest.content ELSE NULL END AS "lastMessageContent",
              latest.deleted_at AS "lastMessageDeletedAt",
              latest.created_at AS "lastMessageCreatedAt",
              (latest.id IS NOT NULL) AS "hasLastMessage"
       FROM conversations c
       JOIN conversation_participants mine
         ON mine.conversation_id = c.id AND mine.user_id = $1 AND mine.left_at IS NULL
       JOIN conversation_participants other
         ON other.conversation_id = c.id AND other.user_id <> $1 AND other.left_at IS NULL
       LEFT JOIN user_summaries u ON u.user_id = other.user_id
       LEFT JOIN LATERAL (
         SELECT m.id, m.sender_id, m.type, m.content, m.deleted_at, m.created_at
         FROM messages m
         WHERE m.conversation_id = c.id
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT 1
       ) latest ON true
       LEFT JOIN user_summaries latest_sender ON latest_sender.user_id = latest.sender_id
       WHERE ($2::boolean IS NULL OR
         CASE WHEN $2::boolean THEN
           (c.last_message_at IS NOT NULL AND (c.last_message_at, c.created_at, c.id) < ($3::timestamptz, $5::timestamptz, $4::uuid)) OR c.last_message_at IS NULL
         ELSE
           c.last_message_at IS NULL AND (c.created_at, c.id) < ($5::timestamptz, $4::uuid)
         END)
       ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC, c.id DESC
       LIMIT $6`,
      [
        user.id,
        decoded?.hasLastMessage ?? null,
        decoded?.sortAt ?? null,
        decoded?.id ?? null,
        decoded?.createdAt ?? null,
        LIST_LIMIT + 1,
      ],
    );

    const hasMore = rows.length > LIST_LIMIT;
    const pageRows = rows.slice(0, LIST_LIMIT);
    const items = pageRows.map((row) => this.toConversationView(row));
    const last = pageRows.at(-1);
    return {
      items,
      nextCursor: hasMore && last ? this.encodeConversationCursor(last) : null,
    };
  }

  async detail(user: AuthUser, id: string): Promise<ConversationView> {
    await this.requireParticipant(this.ds.manager, id, user.id);
    return this.conversationView(this.ds.manager, id, user.id);
  }

  async artworkSuggestions(
    user: AuthUser,
    conversationId: string,
  ): Promise<ConversationArtworkSuggestion[]> {
    const conversation = await this.detail(user, conversationId);
    if (user.role !== UserRole.Collector) return [];
    const rows = await this.ds.query<
      {
        id: string;
        title: string;
        imageUrl: string | null;
        price: number | string | null;
        reason: 'purchased' | 'liked' | 'shared';
      }[]
    >(
      `WITH candidates AS (
         SELECT a.artwork_id AS id, a.title, a.cover_image_url AS "imageUrl", a.price,
                'purchased'::text AS reason, p.purchased_at AS sort_at, 1 AS priority
         FROM conversation_purchase_summaries p
         JOIN artwork_summaries a ON a.artwork_id = p.artwork_id
         WHERE p.buyer_id = $2 AND p.seller_id = $3 AND a.is_public = true
         UNION ALL
         SELECT a.artwork_id AS id, a.title, a.cover_image_url AS "imageUrl", a.price,
                'liked'::text AS reason, r.created_at AS sort_at, 2 AS priority
         FROM reactions r
         JOIN artwork_summaries a ON a.artwork_id = r.target_id
         WHERE r.user_id = $2 AND r.target_owner_id = $3 AND r.target_type = 'artwork'
           AND a.is_public = true
         UNION ALL
         SELECT a.artwork_id AS id, a.title, a.cover_image_url AS "imageUrl", a.price,
                'shared'::text AS reason, m.created_at AS sort_at, 3 AS priority
         FROM messages m
         JOIN artwork_summaries a ON a.artwork_id::text = m.attachments->>'artworkId'
         WHERE m.conversation_id = $1 AND m.type = 'artwork_share' AND m.deleted_at IS NULL
           AND a.is_public = true
       ), ranked AS (
         SELECT DISTINCT ON (id) id, title, "imageUrl", price, reason, sort_at, priority
         FROM candidates
         ORDER BY id, priority, sort_at DESC
       )
       SELECT id, title, "imageUrl", price, reason
       FROM ranked
       ORDER BY priority, sort_at DESC, id
       LIMIT 8`,
      [conversationId, user.id, conversation.otherParticipant.id],
    );
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      imageUrl: row.imageUrl ?? '',
      price: row.price === null ? null : Number(row.price),
      reason: row.reason,
    }));
  }

  async listMessages(
    user: AuthUser,
    conversationId: string,
    q: MessagesQueryDto,
  ): Promise<MessagesPage> {
    await this.requireParticipant(this.ds.manager, conversationId, user.id);
    if (q.before && q.after) {
      throw new BadRequestException(
        'Chỉ được dùng một trong before hoặc after',
      );
    }

    const cursorId = q.before ?? q.after;
    let cursor: { createdAt: string; id: string } | null = null;
    if (cursorId) {
      const rows = await this.ds.query<{ id: string; createdAt: string }[]>(
        `SELECT id, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.USOF') AS "createdAt"
         FROM messages WHERE id = $1 AND conversation_id = $2`,
        [cursorId, conversationId],
      );
      cursor = rows[0] ?? null;
      if (!cursor) throw new NotFoundException(MESSAGE_NOT_FOUND);
    }

    const direction = q.after ? 'after' : q.before ? 'before' : 'latest';
    const order =
      direction === 'before' || direction === 'latest' ? 'DESC' : 'ASC';
    const comparison = direction === 'after' ? '>' : '<';
    const rows = await this.queryMessages(
      this.ds.manager,
      `WHERE m.conversation_id = $1 ${cursor ? `AND (m.created_at, m.id) ${comparison} ($2, $3)` : ''}`,
      cursor
        ? [conversationId, cursor.createdAt, cursor.id, q.limit]
        : [conversationId, q.limit],
      order,
      cursor ? '$4' : '$2',
    );
    const ordered =
      direction === 'before' || direction === 'latest' ? rows.reverse() : rows;
    const items = ordered.map((row) => this.toMessageView(row));
    return {
      items,
      nextBefore:
        direction !== 'after' && ordered.length === q.limit
          ? (ordered[0]?.id ?? null)
          : null,
    };
  }

  async sendMessage(
    user: AuthUser,
    conversationId: string,
    dto: {
      type:
        | MessageType.Text
        | MessageType.Image
        | MessageType.File
        | MessageType.ArtworkShare;
      content?: string;
      artworkId?: string;
      attachment?: {
        publicId: string;
        version: number;
        signature: string;
        name: string;
      };
      replyToId?: string;
    },
  ): Promise<MessageView> {
    let uploadedPublicId: string | null = null;
    let uploadedResourceType: MediaResourceType = 'image';
    try {
      return await this.ds.transaction(async (manager) => {
        await this.requireParticipant(manager, conversationId, user.id);

        let content: string | null = null;
        let attachments: Record<string, unknown> | unknown[] = [];
        if (dto.type === MessageType.Text) {
          content = dto.content?.trim() ?? '';
          if (content.length < 1 || content.length > 2000) {
            throw new BadRequestException('Tin nhắn dài từ 1 đến 2000 ký tự');
          }
          if (dto.artworkId) {
            throw new BadRequestException(
              'Tin nhắn văn bản không nhận artworkId',
            );
          }
          if (dto.attachment) {
            throw new BadRequestException(
              'Tin nhắn văn bản không nhận tệp đính kèm',
            );
          }
        } else if (dto.type === MessageType.ArtworkShare) {
          if (!dto.artworkId || dto.content?.trim()) {
            throw new BadRequestException(
              'Chia sẻ tác phẩm cần artworkId và không cần content',
            );
          }
          if (dto.attachment) {
            throw new BadRequestException(
              'Chia sẻ tác phẩm không nhận tệp đính kèm',
            );
          }
          const artwork = await manager.findOneBy(ArtworkSummary, {
            artworkId: dto.artworkId,
            isPublic: true,
          });
          if (!artwork) throw new NotFoundException('Không tìm thấy tác phẩm');
          attachments = { artworkId: dto.artworkId };
        } else {
          if (!dto.attachment || dto.artworkId || dto.content?.trim()) {
            throw new BadRequestException('Tin nhắn đính kèm cần đúng một tệp');
          }
          const attachment = dto.attachment;
          const image = dto.type === MessageType.Image;
          uploadedResourceType = image ? 'image' : 'raw';
          const ownerFolder = this.cloudinary.folderFor('messages', user.id);
          if (!attachment.publicId.startsWith(`${ownerFolder}/`)) {
            throw new BadRequestException('Tệp tải lên không hợp lệ');
          }
          if (
            !this.cloudinary.verifyUploadResult(
              attachment.publicId,
              attachment.version,
              attachment.signature,
            )
          ) {
            throw new BadRequestException('Tệp tải lên không hợp lệ');
          }
          uploadedPublicId = attachment.publicId;
          const resource = await this.cloudinary.getResource(
            attachment.publicId,
            uploadedResourceType,
          );
          if (!resource)
            throw new BadRequestException('Không tìm thấy tệp đã tải lên');
          const resourceFormat =
            typeof resource.format === 'string'
              ? resource.format.trim().toLowerCase()
              : '';
          const publicIdExtension = !image
            ? (attachment.publicId.split('.').pop()?.toLowerCase() ?? '')
            : '';
          const format = resourceFormat || publicIdExtension;
          const extension = attachment.name.split('.').pop()?.toLowerCase();
          const allowed = image ? ALLOWED_IMAGE_FORMATS : ALLOWED_RAW_FORMATS;
          const extensionMatches =
            !extension ||
            extension === format ||
            (extension === 'jpeg' && format === 'jpg') ||
            (extension === 'jpg' && format === 'jpeg');
          if (!format || !allowed.includes(format) || !extensionMatches) {
            throw new BadRequestException('Định dạng tệp tải lên không hợp lệ');
          }
          if (resource.bytes > MAX_ATTACHMENT_BYTES) {
            throw new BadRequestException('Mỗi tệp đính kèm tối đa 15 MB');
          }
          const safeName =
            attachment.name
              .replace(/[\\/]/g, '_')
              .split('')
              .filter((character) => {
                const code = character.charCodeAt(0);
                return code >= 32 && code !== 127;
              })
              .join('')
              .trim()
              .slice(0, 255) || `tep.${format}`;
          const mimeType = image
            ? (
                {
                  jpg: 'image/jpeg',
                  jpeg: 'image/jpeg',
                  png: 'image/png',
                  gif: 'image/gif',
                  webp: 'image/webp',
                  heic: 'image/heic',
                } as Record<string, string>
              )[format]
            : FILE_MIME_TYPES[format];
          if (!mimeType)
            throw new BadRequestException('Định dạng tệp tải lên không hợp lệ');
          attachments = {
            kind: image ? 'image' : 'file',
            publicId: attachment.publicId,
            version: resource.version || attachment.version,
            format,
            name: safeName,
            mimeType,
            size: resource.bytes,
            url: image
              ? this.cloudinary.imageUrl(
                  attachment.publicId,
                  resource.version || attachment.version,
                  'medium',
                )
              : this.cloudinary.rawUrl(
                  attachment.publicId,
                  resource.version || attachment.version,
                ),
            resourceType: uploadedResourceType,
          };
        }

        if (dto.replyToId) {
          const reply = await manager.findOneBy(Message, {
            id: dto.replyToId,
            conversationId,
          });
          if (!reply) throw new NotFoundException(MESSAGE_NOT_FOUND);
        }

        const inserted = await manager.query<{ id: string; createdAt: Date }[]>(
          `INSERT INTO messages (conversation_id, sender_id, type, content, attachments, reply_to_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, created_at AS "createdAt"`,
          [
            conversationId,
            user.id,
            dto.type,
            content,
            JSON.stringify(attachments),
            dto.replyToId ?? null,
          ],
        );
        const message = inserted[0];
        if (!message) throw new NotFoundException(CONVERSATION_NOT_FOUND);
        await manager.query(
          `UPDATE conversations
         SET last_message_at = GREATEST(COALESCE(last_message_at, $2), $2), updated_at = now()
         WHERE id = $1`,
          [conversationId, message.createdAt],
        );
        const rows = await this.queryMessages(
          manager,
          'WHERE m.id = $1',
          [message.id],
          'ASC',
          '1',
        );
        if (!rows[0]) throw new NotFoundException(MESSAGE_NOT_FOUND);
        await publishToConversation(manager, conversationId, {
          type: 'message.created',
          conversationId,
          messageId: message.id,
          senderId: user.id,
        });
        const recipients = await manager.query<
          { userId: string; mutedUntil: Date | null }[]
        >(
          `SELECT user_id AS "userId", muted_until AS "mutedUntil"
         FROM conversation_participants
         WHERE conversation_id = $1 AND user_id <> $2 AND left_at IS NULL`,
          [conversationId, user.id],
        );
        const recipient = recipients[0];
        if (!recipient) throw new NotFoundException(CONVERSATION_NOT_FOUND);
        if (
          !recipient.mutedUntil ||
          new Date(recipient.mutedUntil).getTime() <= Date.now()
        ) {
          const actor = await this.notifications.actorSummary(manager, user.id);
          const notificationBody =
            dto.type === MessageType.Text
              ? content?.slice(0, 180)
              : dto.type === MessageType.Image
                ? 'Đã gửi một ảnh'
                : dto.type === MessageType.File
                  ? 'Đã gửi một tệp'
                  : 'Đã chia sẻ một tác phẩm';
          await this.notifications.create(manager, {
            userId: recipient.userId,
            actorId: user.id,
            type: NotificationTypes.MessageReceived,
            targetType: 'conversation',
            targetId: conversationId,
            title: `${actor.fullName} đã gửi tin nhắn`,
            body: notificationBody,
            data: { conversationId, messageId: message.id },
          });
        }
        return this.toMessageView(rows[0]);
      });
    } catch (error) {
      if (uploadedPublicId) {
        await this.cloudinary.destroy([uploadedPublicId], uploadedResourceType);
      }
      throw error;
    }
  }

  async editMessage(
    user: AuthUser,
    conversationId: string,
    messageId: string,
    content: string,
  ): Promise<MessageView> {
    return this.ds.transaction(async (manager) => {
      await this.requireParticipant(manager, conversationId, user.id);
      const rows = await manager.query<
        {
          id: string;
          senderId: string;
          type: MessageType;
          createdAt: Date;
          deletedAt: Date | null;
        }[]
      >(
        `SELECT id, sender_id AS "senderId", type, created_at AS "createdAt", deleted_at AS "deletedAt"
         FROM messages WHERE id = $1 AND conversation_id = $2 FOR UPDATE`,
        [messageId, conversationId],
      );
      const message = rows[0];
      if (!message || message.deletedAt || message.senderId !== user.id) {
        throw new NotFoundException(MESSAGE_NOT_FOUND);
      }
      if (message.type !== MessageType.Text) {
        throw new BadRequestException('Chỉ sửa được tin nhắn văn bản');
      }
      if (Date.now() - new Date(message.createdAt).getTime() > EDIT_WINDOW_MS) {
        throw new BadRequestException('Chỉ sửa tin nhắn trong vòng 15 phút');
      }
      const clean = content.trim();
      if (!clean || clean.length > 2000) {
        throw new BadRequestException('Tin nhắn dài từ 1 đến 2000 ký tự');
      }
      await manager.query(
        `UPDATE messages SET content = $3, edited_at = now()
         WHERE id = $1 AND conversation_id = $2`,
        [messageId, conversationId, clean],
      );
      const rowsAfter = await this.queryMessages(
        manager,
        'WHERE m.id = $1',
        [messageId],
        'ASC',
        '1',
      );
      if (!rowsAfter[0]) throw new NotFoundException(MESSAGE_NOT_FOUND);
      await publishToConversation(manager, conversationId, {
        type: 'message.updated',
        conversationId,
        messageId,
      });
      return this.toMessageView(rowsAfter[0]);
    });
  }

  async removeMessage(
    user: AuthUser,
    conversationId: string,
    messageId: string,
  ): Promise<MessageView> {
    return this.ds.transaction(async (manager) => {
      await this.requireParticipant(manager, conversationId, user.id);
      const [result] = await manager.query<[{ id: string }[], number]>(
        `UPDATE messages SET deleted_at = COALESCE(deleted_at, now())
         WHERE id = $1 AND conversation_id = $2 AND sender_id = $3 AND deleted_at IS NULL
         RETURNING id`,
        [messageId, conversationId, user.id],
      );
      if (!result.length) throw new NotFoundException(MESSAGE_NOT_FOUND);
      const rows = await this.queryMessages(
        manager,
        'WHERE m.id = $1',
        [messageId],
        'ASC',
        '1',
      );
      if (!rows[0]) throw new NotFoundException(MESSAGE_NOT_FOUND);
      await publishToConversation(manager, conversationId, {
        type: 'message.deleted',
        conversationId,
        messageId,
      });
      return this.toMessageView(rows[0]);
    });
  }

  async markRead(
    user: AuthUser,
    conversationId: string,
    messageId: string,
  ): Promise<{ messageId: string; unreadCount: number }> {
    await this.ds.transaction(async (manager) => {
      const participants = await manager.query<
        { lastReadMessageId: string | null }[]
      >(
        `SELECT last_read_message_id AS "lastReadMessageId"
         FROM conversation_participants
         WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
         FOR UPDATE`,
        [conversationId, user.id],
      );
      const participant = participants[0];
      if (!participant) throw new NotFoundException(CONVERSATION_NOT_FOUND);
      const rows = await manager.query<
        {
          id: string;
          createdAt: Date;
          deletedAt: Date | null;
          isNewer: boolean;
        }[]
      >(
        `SELECT target.id, target.created_at AS "createdAt",
                target.deleted_at AS "deletedAt",
                ($3::uuid IS NULL OR (target.created_at, target.id) > (current.created_at, current.id)) AS "isNewer"
         FROM messages target
         LEFT JOIN messages current ON current.id = $3
         WHERE target.id = $1 AND target.conversation_id = $2`,
        [messageId, conversationId, participant.lastReadMessageId],
      );
      const target = rows[0];
      if (!target || target.deletedAt)
        throw new NotFoundException(MESSAGE_NOT_FOUND);
      if (target.isNewer) {
        await manager.query(
          `UPDATE conversation_participants
           SET last_read_message_id = $3, last_read_at = $4
           WHERE conversation_id = $1 AND user_id = $2`,
          [conversationId, user.id, messageId, target.createdAt],
        );
        // Người kia thấy "đã xem"; các tab khác của chính mình cập nhật số chưa đọc.
        await publishToConversation(manager, conversationId, {
          type: 'conversation.read',
          conversationId,
          userId: user.id,
          messageId,
        });
      }
    });
    return { messageId, unreadCount: (await this.unreadCount(user)).count };
  }

  async mute(
    user: AuthUser,
    conversationId: string,
    until: string | null,
  ): Promise<{ mutedUntil: string | null }> {
    await this.requireParticipant(this.ds.manager, conversationId, user.id);
    const date = until === null ? null : new Date(until);
    if (date && Number.isNaN(date.getTime())) {
      throw new BadRequestException('Thời điểm tắt thông báo không hợp lệ');
    }
    const [rows] = await this.ds.query<[{ mutedUntil: Date | null }[], number]>(
      `UPDATE conversation_participants SET muted_until = $3
       WHERE conversation_id = $1 AND user_id = $2
       RETURNING muted_until AS "mutedUntil"`,
      [conversationId, user.id, date],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    return { mutedUntil: row.mutedUntil?.toISOString() ?? null };
  }

  async unreadCount(user: AuthUser): Promise<{ count: number }> {
    const [row] = await this.ds.query<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count
       FROM conversation_participants p
       WHERE p.user_id = $1 AND p.left_at IS NULL
         AND EXISTS (
           SELECT 1 FROM messages m
           LEFT JOIN messages last_read ON last_read.id = p.last_read_message_id
           WHERE m.conversation_id = p.conversation_id
             AND m.sender_id <> p.user_id AND m.deleted_at IS NULL
             AND (last_read.id IS NULL OR (m.created_at, m.id) > (last_read.created_at, last_read.id))
         )`,
      [user.id],
    );
    return { count: Number(row?.count ?? 0) };
  }

  private async conversationView(
    manager: EntityManager,
    conversationId: string,
    userId: string,
  ): Promise<ConversationView> {
    const rows = await manager.query<RawConversation[]>(
      this.conversationQuery('WHERE c.id = $1 AND mine.user_id = $2'),
      [conversationId, userId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    return this.toConversationView(row);
  }

  private conversationQuery(where: string): string {
    return `SELECT c.id, c.type, c.title, c.created_at AS "createdAt",
                   c.last_message_at AS "lastMessageAt",
                   COALESCE(c.last_message_at, c.created_at) AS "sortAt",
                   other.user_id AS "otherUserId", u.full_name AS "otherName",
                   u.avatar_url AS "otherAvatarUrl", u.seller_slug AS "otherSlug",
                   mine.muted_until AS "mutedUntil",
                   (
                     SELECT COUNT(*)::int
                     FROM messages unread
                     LEFT JOIN messages last_read ON last_read.id = mine.last_read_message_id
                     WHERE unread.conversation_id = c.id AND unread.sender_id <> mine.user_id
                       AND unread.deleted_at IS NULL
                       AND (last_read.id IS NULL OR (unread.created_at, unread.id) > (last_read.created_at, last_read.id))
                   ) AS "unreadCount",
                   latest.id AS "lastMessageId", latest.sender_id AS "lastMessageSenderId",
                   last_user.full_name AS "lastMessageSenderName",
                   last_user.avatar_url AS "lastMessageSenderAvatarUrl",
                   latest.type AS "lastMessageType",
                   CASE WHEN latest.deleted_at IS NULL THEN latest.content ELSE NULL END AS "lastMessageContent",
                   latest.deleted_at AS "lastMessageDeletedAt",
                   latest.created_at AS "lastMessageCreatedAt",
                   (latest.id IS NOT NULL) AS "hasLastMessage"
            FROM conversations c
            JOIN conversation_participants mine
              ON mine.conversation_id = c.id AND mine.left_at IS NULL
            JOIN conversation_participants other
              ON other.conversation_id = c.id AND other.user_id <> mine.user_id AND other.left_at IS NULL
            LEFT JOIN user_summaries u ON u.user_id = other.user_id
            LEFT JOIN LATERAL (
              SELECT m.id, m.sender_id, m.type, m.content, m.deleted_at, m.created_at
              FROM messages m WHERE m.conversation_id = c.id
              ORDER BY m.created_at DESC, m.id DESC LIMIT 1
            ) latest ON true
            LEFT JOIN user_summaries last_user ON last_user.user_id = latest.sender_id
            ${where}`;
  }

  private toConversationView(row: RawConversation): ConversationView {
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      otherParticipant: {
        id: row.otherUserId,
        displayName: row.otherName ?? FALLBACK_NAME,
        avatarUrl: row.otherAvatarUrl,
        slug: row.otherSlug,
      },
      lastMessage: row.lastMessageId
        ? {
            id: row.lastMessageId,
            sender: {
              id: row.lastMessageSenderId ?? '',
              displayName: row.lastMessageSenderName ?? FALLBACK_NAME,
              avatarUrl: row.lastMessageSenderAvatarUrl,
            },
            type: row.lastMessageType ?? MessageType.Text,
            content: row.lastMessageContent,
            createdAt: new Date(row.lastMessageCreatedAt!).toISOString(),
            deleted: Boolean(row.lastMessageDeletedAt),
          }
        : null,
      unreadCount: Number(row.unreadCount),
      mutedUntil: row.mutedUntil
        ? new Date(row.mutedUntil).toISOString()
        : null,
      lastMessageAt: row.lastMessageAt
        ? new Date(row.lastMessageAt).toISOString()
        : null,
      createdAt: new Date(row.createdAt).toISOString(),
    };
  }

  private async requireParticipant(
    manager: EntityManager,
    conversationId: string,
    userId: string,
  ): Promise<ConversationParticipant> {
    const participant = await manager.findOneBy(ConversationParticipant, {
      conversationId,
      userId,
      leftAt: IsNull(),
    });
    if (!participant) throw new NotFoundException(CONVERSATION_NOT_FOUND);
    return participant;
  }

  private async queryMessages(
    manager: EntityManager,
    where: string,
    params: unknown[],
    order: 'ASC' | 'DESC',
    limitParam: string,
  ): Promise<RawMessage[]> {
    return manager.query<RawMessage[]>(
      `SELECT m.id, m.conversation_id AS "conversationId", m.sender_id AS "senderId",
              m.type, m.content, m.attachments, m.reply_to_id AS "replyToId",
              m.edited_at AS "editedAt", m.deleted_at AS "deletedAt", m.created_at AS "createdAt",
              sender.full_name AS "senderName", sender.avatar_url AS "senderAvatarUrl",
              art.artwork_id AS "artworkId", art.title AS "artworkTitle",
              art.cover_image_url AS "artworkImageUrl", art.price AS "artworkPrice",
              reply.content AS "replyContent", reply.deleted_at AS "replyDeletedAt",
              reply_sender.full_name AS "replySenderName"
       FROM messages m
       LEFT JOIN user_summaries sender ON sender.user_id = m.sender_id
       LEFT JOIN messages reply ON reply.id = m.reply_to_id
       LEFT JOIN user_summaries reply_sender ON reply_sender.user_id = reply.sender_id
       LEFT JOIN artwork_summaries art
         ON art.artwork_id::text = m.attachments->>'artworkId'
       ${where}
       ORDER BY m.created_at ${order}, m.id ${order}
       LIMIT ${limitParam}`,
      params,
    );
  }

  private toMessageView(row: RawMessage): MessageView {
    const deleted = Boolean(row.deletedAt);
    const view: MessageView = {
      id: row.id,
      conversationId: row.conversationId,
      sender: {
        id: row.senderId,
        displayName: row.senderName ?? FALLBACK_NAME,
        avatarUrl: row.senderAvatarUrl,
      },
      type: row.type,
      content: deleted ? null : row.content,
      editedAt: row.editedAt ? new Date(row.editedAt).toISOString() : null,
      deleted,
      createdAt: new Date(row.createdAt).toISOString(),
    };
    if (!deleted && row.type === MessageType.ArtworkShare && row.artworkId) {
      const artwork: ArtworkMessageView = {
        id: row.artworkId,
        title: row.artworkTitle ?? 'Tác phẩm đã bị gỡ',
        imageUrl: row.artworkImageUrl ?? '',
        price: row.artworkPrice === null ? null : Number(row.artworkPrice),
      };
      view.artwork = artwork;
    }
    if (
      !deleted &&
      (row.type === MessageType.Image || row.type === MessageType.File)
    ) {
      const attachment = Array.isArray(row.attachments)
        ? null
        : row.attachments;
      if (
        attachment &&
        (attachment.kind === 'image' || attachment.kind === 'file') &&
        typeof attachment.name === 'string' &&
        typeof attachment.url === 'string' &&
        typeof attachment.mimeType === 'string' &&
        typeof attachment.size === 'number'
      ) {
        const messageAttachment: MessageAttachmentView = {
          kind: attachment.kind,
          name: attachment.name,
          url: attachment.url,
          mimeType: attachment.mimeType,
          size: attachment.size,
        };
        view.attachment = messageAttachment;
      }
    }
    if (row.replyToId) {
      const reply: ReplyMessageView = {
        id: row.replyToId,
        content: row.replyDeletedAt ? null : row.replyContent,
        senderName: row.replySenderName ?? FALLBACK_NAME,
      };
      view.replyTo = reply;
    }
    return view;
  }

  private encodeConversationCursor(row: RawConversation): string {
    return Buffer.from(
      JSON.stringify({
        hasLastMessage: Boolean(row.hasLastMessage),
        sortAt: row.sortAtExact,
        createdAt: row.createdAtExact,
        id: row.id,
      }),
    ).toString('base64url');
  }

  private decodeConversationCursor(cursor: string): {
    hasLastMessage: boolean;
    sortAt: string;
    createdAt: string;
    id: string;
  } {
    try {
      const value = JSON.parse(
        Buffer.from(cursor, 'base64url').toString('utf8'),
      ) as {
        hasLastMessage?: unknown;
        sortAt?: unknown;
        createdAt?: unknown;
        id?: unknown;
      };
      if (
        typeof value.hasLastMessage !== 'boolean' ||
        typeof value.sortAt !== 'string' ||
        Number.isNaN(Date.parse(value.sortAt)) ||
        typeof value.createdAt !== 'string' ||
        Number.isNaN(Date.parse(value.createdAt)) ||
        typeof value.id !== 'string' ||
        !/^[0-9a-f-]{36}$/i.test(value.id)
      ) {
        throw new Error('invalid cursor');
      }
      return {
        hasLastMessage: value.hasLastMessage,
        sortAt: value.sortAt,
        createdAt: value.createdAt,
        id: value.id,
      };
    } catch {
      throw new BadRequestException('Cursor hội thoại không hợp lệ');
    }
  }
}
