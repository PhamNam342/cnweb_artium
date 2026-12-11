/**
 * Hợp đồng event giữa các service. Routing key = tên event.
 * Danh sách đầy đủ: docs/database/schema-entities.md (mục "Event giữa các service").
 */
export const EVENTS_EXCHANGE = 'artium.events';

export interface EventEnvelope<T = unknown> {
  /** = outbox.id của service phát; consumer dùng làm khóa idempotency (inbox). */
  id: string;
  type: string;
  source: string;
  occurredAt: string;
  payload: T;
}

export const IdentityEvents = {
  UserRegistered: 'identity.user.registered',
  UserUpdated: 'identity.user.updated',
  EmailVerificationRequested: 'identity.email_verification.requested',
  PasswordResetRequested: 'identity.password_reset.requested',
  /** Mã 6 số để đổi mật khẩu khi đang đăng nhập (gửi qua email). */
  PasswordChangeCodeRequested: 'identity.password_change.requested',
  SellerProfileUpserted: 'identity.seller_profile.upserted',
} as const;

export interface UserRegisteredPayload {
  userId: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  provider: 'password' | 'google';
}

export interface UserUpdatedPayload {
  userId: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: string;
  status: string;
}

export interface EmailVerificationRequestedPayload {
  userId: string;
  email: string;
  fullName: string;
  verifyUrl: string;
  expiresAt: string;
}

export interface PasswordResetRequestedPayload {
  userId: string;
  email: string;
  fullName: string;
  resetUrl: string;
  expiresAt: string;
}

export interface PasswordChangeCodeRequestedPayload {
  userId: string;
  email: string;
  fullName: string;
  /** Mã 6 chữ số (chỉ để gửi mail; DB chỉ lưu bản băm) */
  code: string;
  expiresAt: string;
}

export interface SellerProfileUpsertedPayload {
  sellerId: string;
  profileId: string;
  slug: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  /** false khi tài khoản chủ hồ sơ bị quản trị viên khóa (thiếu = true, event cũ). */
  ownerActive?: boolean;
}

export const CatalogEvents = {
  /** Đã giữ đủ hàng cho đơn (commerce tạo link thanh toán). */
  ReservationSucceeded: 'catalog.reservation.succeeded',
  /** Không giữ được hàng (hết hàng, đổi giá, ngừng bán...) => commerce hủy đơn. */
  ReservationFailed: 'catalog.reservation.failed',
  ArtworkPublished: 'catalog.artwork.published',
  ArtworkUpdated: 'catalog.artwork.updated',
  /** Gỡ khỏi công khai: unpublish, lưu trữ hoặc xóa (xem field reason). */
  ArtworkArchived: 'catalog.artwork.archived',
} as const;

/** Snapshot tác phẩm gửi kèm event catalog — đủ để service khác hiển thị mà không gọi lại. */
export interface ArtworkSnapshotPayload {
  artworkId: string;
  sellerId: string;
  title: string;
  coverImageUrl: string | null;
  listingType: string;
  status: string;
  price: number | null;
  quantityAvailable: number;
  /** moderated = quản trị viên ẩn vì vi phạm (status trong payload = archived). */
  reason?: 'unpublished' | 'archived' | 'deleted' | 'moderated';
}

export const SocialEvents = {
  /** Số like của một đối tượng vừa đổi (issue 01). */
  ReactionChanged: 'social.reaction.changed',
  /** Số bình luận của một đối tượng vừa đổi (issue 02). */
  CommentChanged: 'social.comment.changed',
  /** Có người đăng ký sự kiện (kể cả vào danh sách chờ) => CRM thêm vào danh bạ người tổ chức. */
  EventRegistered: 'social.event.registered',
  /** Người dùng mở cuộc trò chuyện mới với một nghệ sĩ => CRM thêm vào danh bạ nghệ sĩ. */
  InquiryStarted: 'social.inquiry.started',
} as const;

export interface EventRegisteredPayload {
  eventId: string;
  eventTitle: string;
  organizerId: string;
  userId: string;
  status: 'registered' | 'waitlisted';
}

export interface InquiryStartedPayload {
  conversationId: string;
  sellerId: string;
  userId: string;
}

/**
 * Mang SỐ ĐẾM MỚI NHẤT (không phải +1 / -1): consumer nhận trùng hoặc sai thứ tự vẫn ra đúng.
 * Catalog dùng để cập nhật artworks.like_count / comment_count.
 */
export interface SocialCountChangedPayload {
  targetType: 'artwork' | 'moment' | 'comment' | 'moodboard' | 'review';
  targetId: string;
  targetOwnerId: string;
  count: number;
}

/* ------------------------------- Commerce ------------------------------- */

export const CommerceEvents = {
  /** Đơn mới (chờ thanh toán) => catalog giữ hàng. */
  OrderCreated: 'commerce.order.created',
  /** Đã thanh toán => catalog chốt giữ hàng. */
  OrderPaid: 'commerce.order.paid',
  /** Hủy (người mua hủy, hết hạn thanh toán, không giữ được hàng) => catalog nhả hàng. */
  OrderCancelled: 'commerce.order.cancelled',
  SellerOrderShipped: 'commerce.seller_order.shipped',
  SellerOrderDelivered: 'commerce.seller_order.delivered',
  /** Đã hoàn tiền đơn đã thanh toán => catalog trả lại hàng cho các phần chưa gửi. */
  OrderRefunded: 'commerce.order.refunded',
  /** Khách đã trả hóa đơn => catalog trừ kho các tác phẩm có trong hóa đơn. */
  InvoicePaid: 'commerce.invoice.paid',
} as const;

export interface OrderLinePayload {
  artworkId: string;
  sellerId: string;
  quantity: number;
  /** Giá (VND) người mua thấy lúc đặt; catalog từ chối nếu giá hiện tại khác. */
  unitPrice: number;
}

export interface OrderCreatedPayload {
  orderId: string;
  orderNumber: string;
  buyerId: string;
  items: OrderLinePayload[];
  /** Hạn thanh toán (ISO) — hạn giữ hàng. */
  expiresAt: string;
}

export interface OrderPaidPayload {
  orderId: string;
  orderNumber: string;
  buyerId: string;
  totalAmount: number;
  paidAt: string;
  items: OrderLinePayload[];
  sellerIds: string[];
}

export interface OrderCancelledPayload {
  orderId: string;
  orderNumber: string;
  buyerId: string;
  reason: string;
  items: OrderLinePayload[];
}

export interface OrderRefundedPayload {
  orderId: string;
  orderNumber: string;
  buyerId: string;
  amount: number;
  /** Tác phẩm được trả lại kho (thuộc phần đơn CHƯA gửi hàng). */
  restockItems: OrderLinePayload[];
}

export interface InvoicePaidPayload {
  invoiceId: string;
  invoiceNumber: string;
  sellerId: string;
  buyerId: string | null;
  /** Thông tin khách ghi trên hóa đơn (CRM thêm vào danh bạ khi khách không có tài khoản). */
  customerEmail?: string;
  customerName?: string;
  totalAmount: number;
  paidAt: string;
  /** Dòng hóa đơn gắn với tác phẩm (dòng dịch vụ không có). */
  items: { artworkId: string; quantity: number }[];
}

export interface ReservationProblem {
  artworkId: string;
  reason: string;
}

export interface ReservationResultPayload {
  orderId: string;
  /** Chỉ có khi thất bại. */
  problems?: ReservationProblem[];
}

export interface SellerOrderShipmentPayload {
  sellerOrderId: string;
  orderId: string;
  orderNumber: string;
  buyerId: string;
  sellerId: string;
  carrier?: string | null;
  trackingNumber?: string | null;
}

export interface SellerOrderDeliveredPayload extends SellerOrderShipmentPayload {
  /** Người xác nhận đã giao: người mua hoặc nghệ sĩ. */
  confirmedById: string;
  /** Tất cả phần đơn đã giao và đơn mua đã chuyển sang hoàn tất. */
  orderCompleted: boolean;
}
