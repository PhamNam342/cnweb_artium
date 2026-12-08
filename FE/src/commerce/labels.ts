import { formatVnd } from '../artworks/units';
import type {
  InvoiceStatus,
  OrderStage,
  PayoutStatus,
  RefundStatus,
  SellerOrderStatus,
} from './types';

export const vnd = (n: number) => `${formatVnd(n)} ₫`;

export const STAGE_LABEL: Record<OrderStage, string> = {
  reserving: 'Đang giữ hàng',
  awaiting_payment: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
  refunded: 'Đã hoàn tiền',
};

export const SELLER_ORDER_LABEL: Record<SellerOrderStatus, string> = {
  pending: 'Chờ thanh toán',
  confirmed: 'Chờ gửi hàng',
  shipped: 'Đang giao',
  delivered: 'Đã giao',
  cancelled: 'Đã hủy',
};

export const CARRIERS = [
  'Giao Hàng Nhanh (GHN)',
  'Giao Hàng Tiết Kiệm (GHTK)',
  'Viettel Post',
  'VNPost',
  'J&T Express',
  'Ninja Van',
  'Ahamove',
];

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function addressText(a: {
  line1: string;
  ward?: string | null;
  district?: string | null;
  province: string;
}): string {
  return [a.line1, a.ward, a.district, a.province].filter(Boolean).join(', ');
}

/** "14:59" còn lại tới hạn; null khi đã hết. */
export function countdown(untilIso: string, now = Date.now()): string | null {
  const ms = Date.parse(untilIso) - now;
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const INVOICE_LABEL: Record<InvoiceStatus, string> = {
  draft: 'Nháp',
  sent: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  cancelled: 'Đã hủy',
};

export const PAYOUT_LABEL: Record<PayoutStatus, string> = {
  pending: 'Chờ xử lý',
  processing: 'Đang chuyển khoản',
  paid: 'Đã chuyển',
  failed: 'Chuyển lỗi',
};

export const REFUND_LABEL: Record<RefundStatus, string> = {
  pending: 'Chờ xử lý',
  completed: 'Đã hoàn',
  rejected: 'Từ chối',
};

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/** "Giảm 10% (tối đa 200.000 ₫)" / "Giảm 50.000 ₫". */
export function discountText(p: {
  discountType: 'percent' | 'fixed';
  discountValue: number;
  maxDiscountAmount: number | null;
}): string {
  return p.discountType === 'percent'
    ? `Giảm ${p.discountValue}%${p.maxDiscountAmount ? ` (tối đa ${vnd(p.maxDiscountAmount)})` : ''}`
    : `Giảm ${vnd(p.discountValue)}`;
}
