import { api } from '../../lib/api';
import type { UploadTicket } from '../../artworks/types';

export type ConversationMessageType = 'text' | 'image' | 'file' | 'artwork_share';

export interface ConversationAttachment {
  kind: 'image' | 'file';
  name: string;
  url: string;
  mimeType: string;
  size: number;
}

export interface ConversationUploadTicket extends UploadTicket {
  resourceType: 'image' | 'raw';
}

export interface ConversationParticipant {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  slug: string | null;
}

export interface ConversationArtwork {
  id: string;
  title: string;
  imageUrl: string;
  price: number | null;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  sender: { id: string; displayName: string; avatarUrl: string | null };
  type: ConversationMessageType;
  content: string | null;
  artwork?: ConversationArtwork;
  attachment?: ConversationAttachment;
  replyTo?: { id: string; content: string | null; senderName: string };
  editedAt: string | null;
  deleted: boolean;
  createdAt: string;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group' | 'inquiry';
  title: string | null;
  otherParticipant: ConversationParticipant;
  lastMessage: Pick<
    ConversationMessage,
    'id' | 'sender' | 'type' | 'content' | 'createdAt' | 'deleted'
  > | null;
  unreadCount: number;
  mutedUntil: string | null;
  lastMessageAt: string | null;
  createdAt: string;
}

export interface ConversationsPage {
  items: Conversation[];
  nextCursor: string | null;
}

export interface MessagesPage {
  items: ConversationMessage[];
  nextBefore: string | null;
}

export interface ArtworkSuggestion extends ConversationArtwork {
  reason: 'purchased' | 'liked' | 'shared';
}

export const conversationsApi = {
  list: (cursor?: string, signal?: AbortSignal) =>
    api<ConversationsPage>('/conversations', {
      signal,
      query: { cursor },
    }),
  unreadCount: (signal?: AbortSignal) =>
    api<{ count: number }>('/conversations/unread-count', { signal }),
  open: (userId: string) => api<Conversation>('/conversations', { body: { userId } }),
  detail: (id: string, signal?: AbortSignal) =>
    api<Conversation>(`/conversations/${id}`, { signal }),
  artworkSuggestions: (id: string, signal?: AbortSignal) =>
    api<ArtworkSuggestion[]>(`/conversations/${id}/artwork-suggestions`, { signal }),
  uploadTicket: (id: string, kind: 'image' | 'file', extension: string) =>
    api<ConversationUploadTicket>(`/conversations/${id}/upload-ticket`, {
      method: 'POST',
      body: { kind, extension },
    }),
  messages: (
    id: string,
    query: { before?: string; after?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) =>
    api<MessagesPage>(`/conversations/${id}/messages`, {
      signal,
      query: {
        before: query.before,
        after: query.after,
        limit: query.limit ? String(query.limit) : undefined,
      },
    }),
  send: (
    id: string,
    body:
      | { type: 'text'; content: string; replyToId?: string }
      | { type: 'artwork_share'; artworkId: string; replyToId?: string }
      | {
          type: 'image' | 'file';
          attachment: { publicId: string; version: number; signature: string; name: string };
          replyToId?: string;
        },
  ) => api<ConversationMessage>(`/conversations/${id}/messages`, { body }),
  edit: (conversationId: string, messageId: string, content: string) =>
    api<ConversationMessage>(`/conversations/${conversationId}/messages/${messageId}`, {
      method: 'PATCH',
      body: { content },
    }),
  remove: (conversationId: string, messageId: string) =>
    api<ConversationMessage>(`/conversations/${conversationId}/messages/${messageId}`, {
      method: 'DELETE',
    }),
  read: (conversationId: string, messageId: string) =>
    api<{ messageId: string; unreadCount: number }>(`/conversations/${conversationId}/read`, {
      body: { messageId },
    }),
  mute: (conversationId: string, until: string | null) =>
    api<{ mutedUntil: string | null }>(`/conversations/${conversationId}/mute`, {
      method: 'PATCH',
      body: { until },
    }),
};
