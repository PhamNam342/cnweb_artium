import type { NotificationItem } from '../types';

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * Xác định đường dẫn điều hướng khi người dùng bấm vào một thông báo.
 * - `order.paid` -> `/studio/orders`
 * - `buyer.order.confirmed` -> `/orders/:id` (hoặc `/orders`)
 * - trạng thái đơn mua -> `/orders/:id` (hoặc `/orders`)
 * - thông báo đơn bán -> `/studio/orders`
 * - `seller_order.shipped` -> `/orders/:id` (hoặc `/orders`)
 * - `social.followed` -> `/artists/:slug` (hoặc `/profile` nếu chưa có trang nghệ sĩ)
 * - tác phẩm -> `/artworks/:id`
 * - moment -> `/moments`
 * - sự kiện -> `/events/:id`; có người đăng ký (gửi người tổ chức) -> `/events/:id/guests`
 * - `report.resolved` (gửi người báo cáo) -> `/home` (nội dung có thể đã bị gỡ)
 * - `moderation.content_hidden` (gửi chủ nội dung) -> trang sửa tác phẩm / sự kiện / nơi có bình luận
 */
export function resolveNotificationPath(n: NotificationItem): string {
  if (n.type === 'social.message.received') {
    const conversationId = str(n.data.conversationId);
    return conversationId ? `/messages/${conversationId}` : '/messages';
  }
  if (n.type === 'report.resolved') return '/home';
  if (n.type === 'moderation.content_hidden') {
    if (n.targetType === 'artwork' && n.targetId) return `/studio/artworks/${n.targetId}/edit`;
    if (n.targetType === 'event' && n.targetId) return `/events/${n.targetId}`;
    const onArtwork = n.data.targetType === 'artwork' ? str(n.data.targetId) : null;
    return onArtwork ? `/artworks/${onArtwork}` : '/home';
  }
  const eventId = str(n.data.eventId) ?? (n.targetType === 'event' ? n.targetId : null);
  if (eventId) {
    return n.type === 'organizer.event.registered'
      ? `/events/${eventId}/guests`
      : `/events/${eventId}`;
  }
  if (n.type === 'order.paid') {
    return '/studio/orders';
  }
  if (n.type === 'seller_order.shipped') {
    const orderId = str(n.data.orderId) ?? (n.targetType === 'order' ? n.targetId : null);
    return orderId ? `/orders/${orderId}` : '/orders';
  }
  if (n.type === 'buyer.order.confirmed') {
    const orderId = str(n.data.orderId) ?? (n.targetType === 'order' ? n.targetId : null);
    return orderId ? `/orders/${orderId}` : '/orders';
  }
  if (
    n.type === 'buyer.order.delivered' ||
    n.type === 'order.completed' ||
    n.type === 'order.cancelled' ||
    n.type === 'order.refunded'
  ) {
    const orderId = str(n.data.orderId) ?? (n.targetType === 'order' ? n.targetId : null);
    return orderId ? `/orders/${orderId}` : '/orders';
  }
  if (n.type === 'seller.order.delivered' || n.type === 'seller.order.completed') {
    return '/studio/orders';
  }
  if (n.type === 'social.followed') {
    const slug = n.actor?.sellerSlug ?? str(n.data.sellerSlug);
    return slug ? `/artists/${slug}` : '/profile';
  }
  const artworkId = str(n.data.artworkId) ?? (n.targetType === 'artwork' ? n.targetId : null);
  if (artworkId) return `/artworks/${artworkId}`;

  const momentId = str(n.data.momentId) ?? (n.targetType === 'moment' ? n.targetId : null);
  if (momentId) return '/moments';

  return '/home';
}
