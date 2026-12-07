import { api } from '../lib/api';
import type {
  Cart,
  CreateOrderBody,
  Order,
  Page,
  PaymentMode,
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
};

export const paymentsApi = {
  config: () => api<{ mode: PaymentMode }>('/payments/config'),
  mockPay: (orderId: string) =>
    api<void>(`/payments/mock/${orderId}/pay`, { method: 'POST', body: {} }),
  /** Gửi tham số vnp_* VNPay trả về để server kiểm chữ ký và ghi nhận kết quả. */
  vnpayReturn: (params: Record<string, string>) =>
    api<{ orderId: string; success: boolean; message: string }>('/payments/vnpay/return', {
      method: 'POST',
      body: { params },
    }),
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
