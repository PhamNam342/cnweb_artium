import { api } from '../lib/api';
import { commentsMock } from './comments/comments.mock';
import type { Comment, CommentTargetType } from './comments/types';
import { followsMock } from './follows/follows.mock';
import type { FollowActionResult, FollowStats } from './follows/types';
import type {
  CreateMomentBody,
  MarkAllReadResult,
  MarkReadResult,
  Moment,
  MomentMediaType,
  MomentUploadTicket,
  NotificationItem,
  Page,
  UnreadCountResult,
  UserSummary,
} from './types';

/**
 * Client API của social service (gateway: /api/follows, /api/reactions, /api/comments, /api/moments).
 * Mỗi tính năng điền vào nhóm của mình để hai người làm song song không sửa cùng một chỗ:
 *   reactionsApi — issue 01 (Like)
 *   commentsApi  — issue 02 (Bình luận)
 *   followsApi   — issue 03 (Theo dõi)
 *   momentsApi   — issue 04, 05 (Moments)
 * Gọi API bằng `api()` trong ../lib/api (tự gắn token, tự refresh khi 401).
 * VITE_SOCIAL_MOCK=true: dùng dữ liệu giả, không cần social service.
 */
const MOCK = import.meta.env.VITE_SOCIAL_MOCK === 'true';

/** Đối tượng like ("tym") được: tác phẩm, moment, bình luận. */
export type LikeTargetType = 'artwork' | 'moment' | 'comment';
export interface ReactionState {
  liked: boolean;
  count: number;
}

export const reactionsApi = {
  get: (type: LikeTargetType, id: string) => api<ReactionState>(`/reactions/${type}/${id}`),
  like: (type: LikeTargetType, id: string) =>
    api<ReactionState>(`/reactions/${type}/${id}`, { method: 'PUT' }),
  unlike: (type: LikeTargetType, id: string) =>
    api<ReactionState>(`/reactions/${type}/${id}`, { method: 'DELETE' }),
  /** Nhiều đối tượng trong 1 request (thẻ trang Khám phá, feed). Tối đa 100 id. */
  status: (type: LikeTargetType, ids: string[]) =>
    api<Record<string, ReactionState>>('/reactions/status', {
      body: { targetType: type, ids },
    }),
};

export interface CommentListQuery {
  targetType: CommentTargetType;
  targetId: string;
  page?: number;
  pageSize?: number;
}

const realCommentsApi = {
  list: (q: CommentListQuery) =>
    api<Page<Comment>>('/comments', {
      query: {
        targetType: q.targetType,
        targetId: q.targetId,
        page: q.page ? String(q.page) : undefined,
        pageSize: q.pageSize ? String(q.pageSize) : undefined,
      },
    }),
  replies: (id: string, q: { page?: number; pageSize?: number } = {}) =>
    api<Page<Comment>>(`/comments/${id}/replies`, {
      query: {
        page: q.page ? String(q.page) : undefined,
        pageSize: q.pageSize ? String(q.pageSize) : undefined,
      },
    }),
  create: (body: {
    targetType: CommentTargetType;
    targetId: string;
    content: string;
    parentId?: string;
  }) => api<Comment>('/comments', { method: 'POST', body }),
  update: (id: string, body: { content: string }) =>
    api<Comment>(`/comments/${id}`, { method: 'PATCH', body }),
  remove: (id: string) => api<void>(`/comments/${id}`, { method: 'DELETE' }),
};

export const commentsApi: typeof realCommentsApi = MOCK ? commentsMock : realCommentsApi;

const realFollowsApi = {
  follow: (userId: string) => api<FollowActionResult>(`/follows/${userId}`, { method: 'POST' }),
  unfollow: (userId: string) => api<FollowActionResult>(`/follows/${userId}`, { method: 'DELETE' }),
  stats: (userId: string) => api<FollowStats>(`/follows/${userId}/stats`),
  followers: (userId: string, q: { page?: number; pageSize?: number } = {}) =>
    api<Page<UserSummary>>(`/follows/${userId}/followers`, {
      query: {
        page: q.page ? String(q.page) : undefined,
        pageSize: q.pageSize ? String(q.pageSize) : undefined,
      },
    }),
  following: (userId: string, q: { page?: number; pageSize?: number } = {}) =>
    api<Page<UserSummary>>(`/follows/${userId}/following`, {
      query: {
        page: q.page ? String(q.page) : undefined,
        pageSize: q.pageSize ? String(q.pageSize) : undefined,
      },
    }),
};

export const followsApi: typeof realFollowsApi = MOCK ? followsMock : realFollowsApi;

export const momentsApi = {
  /** Vé upload 1 file thẳng lên Cloudinary (ảnh: /image/upload, video: /video/upload). */
  uploadTicket: (mediaType: MomentMediaType) =>
    api<MomentUploadTicket>('/moments/upload-ticket', { body: { mediaType } }),
  create: (body: CreateMomentBody) => api<Moment>('/moments', { body }),
  remove: (id: string) => api<void>(`/moments/${id}`, { method: 'DELETE' }),
  /** Moment của tôi: đang hiển thị (còn hạn) hoặc đã hết hạn, mới nhất trước. */
  listMine: (status: 'active' | 'expired', page = 1, signal?: AbortSignal) =>
    api<Page<Moment>>('/moments/me', {
      signal,
      query: { status, page: String(page), pageSize: '24' },
    }),
  /** Feed công khai: moment còn hạn của mọi người (all) hoặc người mình theo dõi (following). */
  feed: (scope: 'all' | 'following', page = 1, signal?: AbortSignal) =>
    api<Page<Moment>>('/moments/feed', {
      signal,
      query: { scope, page: String(page), pageSize: '24' },
    }),
  /** Moment còn hạn của một người (trang nghệ sĩ). */
  listByUser: (userId: string, page = 1, signal?: AbortSignal) =>
    api<Page<Moment>>(`/moments/user/${userId}`, {
      signal,
      query: { page: String(page), pageSize: '24' },
    }),
};

export const notificationsApi = {
  list: (q: { page?: number; pageSize?: number } = {}, signal?: AbortSignal) =>
    api<Page<NotificationItem>>('/notifications', {
      signal,
      query: {
        page: q.page ? String(q.page) : undefined,
        pageSize: q.pageSize ? String(q.pageSize) : undefined,
      },
    }),
  unreadCount: (signal?: AbortSignal) =>
    api<UnreadCountResult>('/notifications/unread-count', { signal }),
  markRead: (id: string) => api<MarkReadResult>(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllRead: () => api<MarkAllReadResult>('/notifications/read-all', { method: 'POST' }),
};
