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
  promotionCode: string | null;
  shippingAddress: ShippingAddress;
  buyerNote: string | null;
  createdAt: string;
  paymentExpiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  itemCount: number;
  payment: Payment | null;
  refund: RefundSummary | null;
  sellerOrders: SellerOrder[];
}

export type RefundStatus = 'pending' | 'completed' | 'rejected';

export interface RefundSummary {
  id: string;
  status: RefundStatus;
  amount: number;
  reason: string;
  rejectionReason: string | null;
  bankTransferRef: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface BankAccount {
  bankName: string;
  accountNumber: string;
  accountName: string;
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
  promotionCode?: string;
}

// ---- Mã giảm giá ----
export type DiscountType = 'percent' | 'fixed';

export interface Promotion {
  id: string;
  code: string;
  description: string | null;
  /** null = mã của sàn. */
  sellerId: string | null;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount: number | null;
  startsAt: string;
  endsAt: string | null;
  maxUses: number | null;
  maxUsesPerUser: number;
  usedCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface PromotionInput {
  code: string;
  description?: string | null;
  discountType: DiscountType;
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  startsAt?: string;
  endsAt?: string | null;
  maxUses?: number | null;
  maxUsesPerUser?: number;
}

export interface PromotionPreview {
  code: string;
  description: string | null;
  sellerId: string | null;
  subtotal: number;
  eligibleSubtotal: number;
  discountAmount: number;
  totalAmount: number;
}

// ---- Hóa đơn ----
export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'cancelled';

export interface InvoiceItem {
  id?: string;
  artworkId: string | null;
  description: string;
  unitPrice: number;
  quantity: number;
  lineTotal?: number;
}

export interface PublicInvoice {
  id: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  seller: SellerRef;
  customerName: string;
  items: Required<InvoiceItem>[];
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  note: string | null;
  dueAt: string | null;
  sentAt: string | null;
  paidAt: string | null;
  payment: Payment | null;
}

export interface Invoice extends PublicInvoice {
  customerEmail: string;
  buyerId: string | null;
  createdAt: string;
  payUrl: string;
}

export interface InvoiceInput {
  customerName: string;
  customerEmail: string;
  items: { artworkId?: string | null; description: string; unitPrice: number; quantity: number }[];
  discountAmount?: number;
  note?: string | null;
  dueAt?: string | null;
}

// ---- Chi trả cho nghệ sĩ ----
export interface PayoutAccount extends BankAccount {
  bankBin: string;
  isVerified: boolean;
  updatedAt: string;
}

export interface EarningItem {
  source: 'order' | 'invoice';
  id: string;
  number: string;
  amount: number;
  settledAt: string | null;
  availableAt: string | null;
}

export interface PayoutSummary {
  account: PayoutAccount | null;
  holdDays: number;
  minAmount: number;
  feePercent: number;
  available: { amount: number; items: EarningItem[] };
  onHold: { amount: number; items: EarningItem[] };
  inProgressAmount: number;
  paidOutAmount: number;
}

export type PayoutStatus = 'pending' | 'processing' | 'paid' | 'failed';

export interface Payout {
  id: string;
  seller: SellerRef;
  amount: number;
  status: PayoutStatus;
  transferReference: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
  account: PayoutAccount | null;
  items: { source: 'order' | 'invoice'; id: string; number: string; amount: number }[];
}

// ---- Hoàn tiền (admin) ----
export interface RefundTarget {
  type: 'order' | 'invoice';
  id: string;
  number: string;
  buyerId: string | null;
}

export interface AdminRefund {
  id: string;
  status: RefundStatus;
  amount: number;
  reason: string;
  refundAccount: BankAccount | null;
  bankTransferRef: string | null;
  rejectionReason: string | null;
  requestedBy: string | null;
  createdAt: string;
  processedAt: string | null;
  target: RefundTarget;
}

export interface RefundAttention {
  paymentId: string;
  amount: number;
  paidAt: string | null;
  target: RefundTarget;
  note: string;
}
