import { api } from '../lib/api';
import type {
  AdminRefund,
  BankAccount,
  Cart,
  CreateOrderBody,
  Invoice,
  InvoiceInput,
  InvoiceStatus,
  Order,
  Page,
  PaymentMode,
  Payout,
  PayoutAccount,
  PayoutStatus,
  PayoutSummary,
  Promotion,
  PromotionInput,
  PromotionPreview,
  PublicInvoice,
  RefundAttention,
  RefundStatus,
  SellerOrder,
  SellerOrderStatus,
} from './types';

/** Gọi commerce service qua gateway (/api/cart, /api/orders, /api/seller-orders, /api/payments). */
export const cartApi = {
  get: (signal?: AbortSignal) => api<Cart>('/cart', { signal }),
  add: (artworkId: string, quantity = 1) =>
    api<Cart>('/cart/items', { body: { artworkId, quantity } }),
  setQuantity: (artworkId: string, quantity: number) =>
    api<Cart>(`/cart/items/${artworkId}`, { method: 'PATCH', body: { quantity } }),
  remove: (artworkId: string) => api<Cart>(`/cart/items/${artworkId}`, { method: 'DELETE' }),
};

export const ordersApi = {
  create: (body: CreateOrderBody) => api<Order>('/orders', { body }),
  list: (q: { status?: string; page?: number } = {}, signal?: AbortSignal) =>
    api<Page<Order>>('/orders', {
      signal,
      query: { status: q.status, page: q.page ? String(q.page) : undefined, pageSize: '10' },
    }),
  get: (id: string, signal?: AbortSignal) => api<Order>(`/orders/${id}`, { signal }),
  cancel: (id: string) => api<Order>(`/orders/${id}/cancel`, { method: 'POST', body: {} }),
  /** Hỏi lại PayOS khi người mua quay về từ trang thanh toán. */
  refreshPayment: (id: string) =>
    api<Order>(`/orders/${id}/payment/refresh`, { method: 'POST', body: {} }),
  /** Hủy đơn đã thanh toán (chưa gửi hàng) và yêu cầu hoàn tiền. */
  requestRefund: (id: string, body: { reason: string; account: BankAccount }) =>
    api<Order>(`/orders/${id}/refund`, { body }),
};

export const paymentsApi = {
  config: () => api<{ mode: PaymentMode }>('/payments/config'),
  mockPay: (orderId: string) =>
    api<void>(`/payments/mock/${orderId}/pay`, { method: 'POST', body: {} }),
  mockPayInvoice: (invoiceId: string) =>
    api<void>(`/payments/mock/invoices/${invoiceId}/pay`, { method: 'POST', body: {} }),
  /** Gửi tham số vnp_* VNPay trả về để server kiểm chữ ký và ghi nhận kết quả. */
  vnpayReturn: (params: Record<string, string>) =>
    api<{ orderId: string | null; invoiceId: string | null; success: boolean; message: string }>(
      '/payments/vnpay/return',
      { method: 'POST', body: { params } },
    ),
};

/** Mã giảm giá: nghệ sĩ quản lý mã của mình, admin quản lý mã sàn, người mua xem trước. */
export const promotionsApi = {
  list: (q: { state?: 'active' | 'inactive'; page?: number } = {}, signal?: AbortSignal) =>
    api<Page<Promotion>>('/promotions', {
      signal,
      query: { state: q.state, page: q.page ? String(q.page) : undefined, pageSize: '50' },
    }),
  create: (body: PromotionInput) => api<Promotion>('/promotions', { body }),
  update: (id: string, body: Partial<PromotionInput> & { isActive?: boolean }) =>
    api<Promotion>(`/promotions/${id}`, { method: 'PATCH', body }),
  preview: (code: string, items?: { artworkId: string; quantity: number }[]) =>
    api<PromotionPreview>('/promotions/preview', { body: { code, items } }),
};

export type InvoicePage = Page<Invoice> & {
  counts: Record<InvoiceStatus, number>;
  /** Tổng tiền theo trạng thái (toàn bộ hóa đơn của nghệ sĩ, không theo trang) */
  amounts: Record<InvoiceStatus, number>;
};

export const invoicesApi = {
  list: (
    p: { status?: InvoiceStatus; q?: string; page?: number; pageSize?: number },
    signal?: AbortSignal,
  ) =>
    api<InvoicePage>('/invoices', {
      signal,
      query: {
        status: p.status,
        q: p.q || undefined,
        page: String(p.page ?? 1),
        pageSize: String(p.pageSize ?? 20),
      },
    }),
  get: (id: string, signal?: AbortSignal) => api<Invoice>(`/invoices/${id}`, { signal }),
  create: (body: InvoiceInput) => api<Invoice>('/invoices', { body }),
  update: (id: string, body: InvoiceInput) =>
    api<Invoice>(`/invoices/${id}`, { method: 'PUT', body }),
  send: (id: string) => api<Invoice>(`/invoices/${id}/send`, { method: 'POST', body: {} }),
  cancel: (id: string) => api<Invoice>(`/invoices/${id}/cancel`, { method: 'POST', body: {} }),
  /** Khách xem hóa đơn qua link. */
  view: (id: string, signal?: AbortSignal) =>
    api<PublicInvoice>(`/invoices/${id}/public`, { signal }),
  pay: (id: string) => api<PublicInvoice>(`/invoices/${id}/pay`, { method: 'POST', body: {} }),
  refreshPayment: (id: string) =>
    api<PublicInvoice>(`/invoices/${id}/payment/refresh`, { method: 'POST', body: {} }),
};

export const payoutsApi = {
  summary: (signal?: AbortSignal) => api<PayoutSummary>('/payouts/summary', { signal }),
  saveAccount: (body: Omit<PayoutAccount, 'isVerified' | 'updatedAt'>) =>
    api<PayoutAccount>('/payouts/account', { method: 'PUT', body }),
  request: () => api<Payout>('/payouts', { method: 'POST', body: {} }),
  list: (page = 1, signal?: AbortSignal) =>
    api<Page<Payout>>('/payouts', { signal, query: { page: String(page), pageSize: '20' } }),
};

/** Chỉ admin. */
export const adminApi = {
  refunds: (status: RefundStatus | undefined, signal?: AbortSignal) =>
    api<Page<AdminRefund>>('/refunds', { signal, query: { status, pageSize: '50' } }),
  refundAttention: (signal?: AbortSignal) =>
    api<RefundAttention[]>('/refunds/attention', { signal }),
  createRefund: (body: { orderId?: string; invoiceId?: string; reason: string }) =>
    api<AdminRefund>('/refunds', { body }),
  completeRefund: (id: string, bankTransferRef: string) =>
    api<AdminRefund>(`/refunds/${id}/complete`, { body: { bankTransferRef } }),
  rejectRefund: (id: string, reason: string) =>
    api<AdminRefund>(`/refunds/${id}/reject`, { body: { reason } }),
  payouts: (status: PayoutStatus | undefined, signal?: AbortSignal) =>
    api<Page<Payout>>('/payouts/admin', { signal, query: { status, pageSize: '50' } }),
  payoutProcessing: (id: string) =>
    api<Payout>(`/payouts/${id}/processing`, { method: 'POST', body: {} }),
  payoutPaid: (id: string, transferReference: string) =>
    api<Payout>(`/payouts/${id}/paid`, { body: { transferReference } }),
  payoutFailed: (id: string, reason: string) =>
    api<Payout>(`/payouts/${id}/failed`, { body: { reason } }),
};

export type SellerOrderPage = Page<SellerOrder> & {
  counts: Record<'confirmed' | 'shipped' | 'delivered', number>;
};

export const sellerOrdersApi = {
  list: (
    status: Exclude<SellerOrderStatus, 'pending' | 'cancelled'>,
    page = 1,
    signal?: AbortSignal,
  ) =>
    api<SellerOrderPage>('/seller-orders', {
      signal,
      query: { status, page: String(page), pageSize: '10' },
    }),
  ship: (id: string, body: { carrier: string; trackingNumber: string }) =>
    api<SellerOrder>(`/seller-orders/${id}/ship`, { body }),
  deliver: (id: string) =>
    api<{ status: SellerOrderStatus; orderStatus: string }>(`/seller-orders/${id}/deliver`, {
      method: 'POST',
      body: {},
    }),
};
