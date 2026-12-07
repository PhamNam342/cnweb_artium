/**
 * Client API của social service (gateway: /api/follows, /api/reactions, /api/comments, /api/moments).
 * Mỗi tính năng điền vào nhóm của mình để hai người làm song song không sửa cùng một chỗ:
 *   reactionsApi — issue 01 (Like)
 *   commentsApi  — issue 02 (Bình luận)
 *   followsApi   — issue 03 (Theo dõi)
 *   momentsApi   — issue 04, 05 (Moments)
 * Gọi API bằng `api()` trong ../lib/api (tự gắn token, tự refresh khi 401).
 */
import { api } from '../lib/api';
import type { CreateMomentBody, Moment, MomentMediaType, MomentUploadTicket, Page } from './types';

export const reactionsApi = {};

export const commentsApi = {};

export const followsApi = {};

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
};
