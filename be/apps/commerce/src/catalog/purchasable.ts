import { ArtworkSummary } from './catalog-projection.entities';

/**
 * Lý do một tác phẩm KHÔNG mua được với số lượng này (null = mua được).
 * Kiểm tra trên projection — catalog vẫn kiểm lại khi giữ hàng.
 */
export function purchaseProblem(
  a: ArtworkSummary | undefined | null,
  quantity: number,
  buyerId: string,
): string | null {
  if (!a) return 'Tác phẩm không còn tồn tại';
  if (a.sellerId === buyerId) return 'Không thể mua tác phẩm của chính mình';
  if (a.status === 'sold_out') return 'Tác phẩm đã hết hàng';
  if (a.status !== 'published' || a.listingType !== 'for_sale') {
    return 'Tác phẩm không còn mở bán';
  }
  if (a.price === null || a.price <= 0) return 'Tác phẩm chưa có giá';
  if (a.quantityAvailable <= 0) return 'Tác phẩm đã hết hàng';
  if (quantity > a.quantityAvailable)
    return `Chỉ còn ${a.quantityAvailable} bản`;
  return null;
}
