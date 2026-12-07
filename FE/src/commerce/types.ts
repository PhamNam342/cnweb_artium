/** Kiểu dữ liệu commerce (khớp be/apps/commerce). Tiền là VND (số nguyên). */
export type { Page } from '../artworks/types';

export interface SellerRef {
  id: string;
  displayName: string;
  slug: string | null;
}

export interface CartLine {
  artworkId: string;
  title: string;
  coverImageUrl: string | null;
  unitPrice: number | null;
  quantity: number;
  available: number;
  lineTotal: number;
  /** Lý do không mua được (null = ổn). */
  problem: string | null;
}

export interface CartGroup {
  seller: SellerRef;
  items: CartLine[];
  subtotal: number;
}

export interface Cart {
  groups: CartGroup[];
  itemCount: number;
  subtotal: number;
  hasProblems: boolean;
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  ward?: string | null;
  district?: string | null;
  province: string;
}

export type OrderStatus = 'pending_payment' | 'paid' | 'completed' | 'cancelled' | 'refunded';
export type OrderStage =
  'reserving' | 'awaiting_payment' | 'paid' | 'completed' | 'cancelled' | 'refunded';
export type SellerOrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentMode = 'payos' | 'vnpay' | 'mock' | 'disabled';

export interface OrderItem {
  artworkId: string;
  title: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface SellerOrder {
  id: string;
  orderId: string;
  orderNumber: string;
  seller: SellerRef;
  status: SellerOrderStatus;
  subtotalAmount: number;
  shippingAmount: number;
  platformFeeAmount: number;
  sellerNetAmount: number;
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  paidAt: string | null;
  items: OrderItem[];
  /** Chỉ có ở API đơn bán. */
  shippingAddress?: ShippingAddress;
  buyerNote?: string | null;
}

export interface Payment {
  mode: PaymentMode;
  status: 'pending' | 'paid' | 'cancelled' | 'expired' | 'failed';
  amount: number;
  checkoutUrl: string | null;
  qrCode: string | null;
  orderCode: number;
  expiresAt: string;
  paidAt: string | null;
}

export interface Order {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  stage: OrderStage;
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  totalAmount: number;
  shippingAddress: ShippingAddress;
  buyerNote: string | null;
  createdAt: string;
  paymentExpiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  itemCount: number;
  payment: Payment | null;
  sellerOrders: SellerOrder[];
}

export interface OrderLine {
  artworkId: string;
  quantity: number;
}

export interface CreateOrderBody {
  shippingAddress: ShippingAddress;
  buyerNote?: string;
  /** "Mua ngay". Bỏ trống => đặt cả giỏ. */
  items?: OrderLine[];
}
