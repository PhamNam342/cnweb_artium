import { api } from '../lib/api';
import { commentsMock } from './comments/comments.mock';
import type { Comment, CommentTargetType } from './comments/types';
import { followsMock } from './follows/follows.mock';
import type { FollowActionResult, FollowStats } from './follows/types';
import type { Page, UserSummary } from './types';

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

export const reactionsApi = {};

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

export const momentsApi = {};
