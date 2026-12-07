import type { UserSummary } from '../types';

/** Bình luận như social service trả về (GET /api/comments). */
export interface Comment {
  id: string;
  author: Pick<UserSummary, 'fullName' | 'avatarUrl'> & Partial<UserSummary>;
  /** null khi đã xóa */
  content: string | null;
  parentId: string | null;
  replyCount: number;
  likeCount: number;
  likedByMe: boolean;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export type CommentTargetType = 'artwork' | 'moment';

export const MAX_COMMENT_LENGTH = 1000;
