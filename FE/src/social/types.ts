/**
 * Kiểu dùng chung cho mọi tính năng Social (like, bình luận, theo dõi, moments).
 * Khớp dữ liệu social service trả về (bảng user_summaries).
 */
import type { UploadTicket } from '../artworks/types';

export type { Page } from '../artworks/types';

/** Loại đối tượng được like / bình luận. */
export type SocialTargetType = 'artwork' | 'moment' | 'comment';

/** Thông tin rút gọn của một người dùng, hiển thị cạnh bình luận, trong danh sách theo dõi, moment... */
export interface UserSummary {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  /** Có giá trị nếu là nghệ sĩ. */
  sellerSlug: string | null;
  /** Người đang xem có theo dõi người này không (chỉ có ở API theo dõi). */
  isFollowing?: boolean;
}

/** Tên hiển thị khi social chưa có thông tin người dùng (projection chưa đồng bộ). */
export const UNKNOWN_USER_NAME = 'Người dùng Artium';

/* ---------------- Moments ---------------- */

export type MomentMediaType = 'image' | 'video';

export interface MomentArtworkRef {
  id: string;
  title: string;
  coverImageUrl: string | null;
}

export interface Moment {
  id: string;
  author: UserSummary;
  caption: string | null;
  mediaType: MomentMediaType;
  mediaUrl: string;
  thumbnailUrl: string;
  /** Chỉ video (giây). */
  durationSec: number | null;
  /** Tác phẩm gắn kèm còn đang công khai, theo thứ tự người đăng chọn. */
  artworks: MomentArtworkRef[];
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  /** Chỉ chủ moment thấy số thật. */
  viewCount: number;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  canDelete: boolean;
}

export interface MomentUploadTicket extends UploadTicket {
  resourceType: MomentMediaType;
  /** null với ảnh. */
  maxDurationSec: number | null;
}

export interface CreateMomentBody {
  media: { publicId: string; version: number; signature: string; mediaType: MomentMediaType };
  caption?: string;
  artworkIds?: string[];
}

/* ---------------- Notifications ---------------- */

export type NotificationType =
  | 'social.reaction.created'
  | 'social.comment.created'
  | 'social.comment.replied'
  | 'social.followed'
  | 'artist.artwork.published'
  | 'followed_artist.artwork.published'
  | 'order.paid'
  | 'buyer.order.confirmed'
  | 'buyer.order.delivered'
  | 'seller.order.delivered'
  | 'seller.order.completed'
  | 'order.completed'
  | 'order.cancelled'
  | 'order.refunded'
  | 'seller_order.shipped'
  | 'social.message.received'
  | 'event.registered'
  | 'event.waitlisted'
  | 'event.promoted'
  | 'event.cancelled'
  | 'organizer.event.registered'
  | 'followed_artist.event.published';

export interface NotificationItem {
  id: string;
  type: NotificationType | string;
  targetType: string | null;
  targetId: string | null;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  actor: UserSummary | null;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCountResult {
  count: number;
}

export interface MarkReadResult {
  id: string;
  readAt: string;
  unreadCount: number;
}

export interface MarkAllReadResult {
  updatedCount: number;
  unreadCount: number;
}
