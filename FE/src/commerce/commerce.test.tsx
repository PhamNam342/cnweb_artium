import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import type { User } from '../lib/types';
import { BuyBox } from './BuyBox';
import { CheckoutPage } from './CheckoutPage';
import { OrderDetailPage } from './OrderDetailPage';
import { ShipDialog } from './SellerOrdersPage';
import type { Order, SellerOrder } from './types';
import { VnpayReturnPage } from './VnpayReturnPage';

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  getCart: vi.fn(),
  create: vi.fn(),
  getOrder: vi.fn(),
  cancel: vi.fn(),
  refresh: vi.fn(),
  ship: vi.fn(),
  vnpayReturn: vi.fn(),
}));

vi.mock('./commerce-api', () => ({
  cartApi: { add: mocks.add, get: mocks.getCart },
  ordersApi: {
    create: mocks.create,
    get: mocks.getOrder,
    cancel: mocks.cancel,
    refreshPayment: mocks.refresh,
  },
  paymentsApi: { vnpayReturn: mocks.vnpayReturn },
  sellerOrdersApi: { ship: mocks.ship, deliver: vi.fn() },
}));

const user = {
  id: 'u1',
  fullName: 'Người Mua',
  phone: '0912345678',
  city: 'Hà Nội',
  role: 'collector',
} as User;

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + JSON.stringify(loc.state ?? null)}</p>;
}

function renderAt(
  ui: React.ReactNode,
  path = '/',
  initial: string | { pathname: string; state?: unknown } = '/',
) {
  return render(
    <AuthContext.Provider value={{ user, status: 'authenticated' } as unknown as AuthContextValue}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path={path} element={ui} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const order = (over: Partial<Order> = {}): Order => ({
  id: 'o1',
  orderNumber: 'ART-20261207-000001',
  status: 'pending_payment',
  stage: 'reserving',
  subtotalAmount: 2_000_000,
  discountAmount: 0,
  promotionCode: null,
  refund: null,
  shippingAmount: 0,
  totalAmount: 2_000_000,
  shippingAddress: {
    fullName: 'Người Mua',
    phone: '0912345678',
    line1: '1 Hàng Bạc',
    province: 'Hà Nội',
  },
  buyerNote: null,
  createdAt: new Date().toISOString(),
  paymentExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  paidAt: null,
  cancelledAt: null,
  cancelReason: null,
  itemCount: 1,
  payment: null,
  sellerOrders: [
    {
      id: 's1',
      orderId: 'o1',
      orderNumber: 'ART-20261207-000001',
      seller: { id: 'a1', displayName: 'Nguyễn Thị Lan', slug: 'lan' },
      status: 'pending',
      subtotalAmount: 2_000_000,
      shippingAmount: 0,
      platformFeeAmount: 200_000,
      sellerNetAmount: 1_800_000,
      carrier: null,
      trackingNumber: null,
      shippedAt: null,
      deliveredAt: null,
      createdAt: new Date().toISOString(),
      paidAt: null,
      items: [
        {
          artworkId: 'w1',
          title: 'Phố cổ mùa thu',
          imageUrl: null,
          unitPrice: 2_000_000,
          quantity: 1,
          lineTotal: 2_000_000,
        },
      ],
    },
  ],
  ...over,
});

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('BuyBox', () => {
  const item = {
    artworkId: 'w1',
    title: 'Phố cổ',
    coverImageUrl: null,
    unitPrice: 2_000_000,
    sellerName: 'Lan',
  };

  it('thêm vào giỏ: báo thành công và có link xem giỏ', async () => {
    mocks.add.mockResolvedValue({ itemCount: 1 });
    renderAt(<BuyBox item={item} available={3} signedIn />);
    await userEvent.selectOptions(screen.getByRole('combobox'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ' }));
    expect(mocks.add).toHaveBeenCalledWith('w1', 2);
    expect(await screen.findByText(/Đã thêm vào giỏ hàng/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem giỏ hàng' })).toHaveAttribute('href', '/cart');
  });

  it('thêm lỗi: hiện lý do từ máy chủ', async () => {
    mocks.add.mockRejectedValue(new ApiError(400, 'Tác phẩm đã hết hàng'));
    renderAt(<BuyBox item={item} available={1} signedIn />);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ' }));
    expect(await screen.findByText('Tác phẩm đã hết hàng')).toBeInTheDocument();
  });

  it('"Mua ngay" chuyển tới trang đặt hàng kèm tác phẩm; chưa đăng nhập thì tới trang đăng nhập', async () => {
    const { unmount } = renderAt(<BuyBox item={item} available={1} signedIn />);
    await userEvent.click(screen.getByRole('button', { name: 'Mua ngay' }));
    expect(screen.getByTestId('where').textContent).toContain('/checkout');
    expect(screen.getByTestId('where').textContent).toContain('"quantity":1');
    unmount();
    renderAt(<BuyBox item={item} available={1} signedIn={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ' }));
    expect(screen.getByTestId('where').textContent).toContain('/login');
    expect(mocks.add).not.toHaveBeenCalled();
  });
});

describe('CheckoutPage', () => {
  const buyNow = {
    buyNow: {
      artworkId: 'w1',
      title: 'Phố cổ mùa thu',
      coverImageUrl: null,
      unitPrice: 2_000_000,
      sellerName: 'Lan',
      quantity: 1,
    },
  };

  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
    mocks.getCart.mockResolvedValue({ groups: [], itemCount: 0, subtotal: 0, hasProblems: false });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('"Mua ngay": điền sẵn tên / SĐT, gửi đúng dữ liệu rồi chuyển tới đơn', async () => {
    mocks.create.mockResolvedValue(order());
    renderAt(<CheckoutPage />, '/checkout', { pathname: '/checkout', state: buyNow });
    expect(screen.getByText('Phố cổ mùa thu')).toBeInTheDocument();
    expect(screen.getByLabelText('Họ tên người nhận')).toHaveValue('Người Mua');
    await userEvent.type(screen.getByLabelText('Địa chỉ (số nhà, đường)'), '1 Hàng Bạc');
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng và thanh toán' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/orders/o1'));
    expect(mocks.create).toHaveBeenCalledWith({
      shippingAddress: expect.objectContaining({
        fullName: 'Người Mua',
        phone: '0912345678',
        line1: '1 Hàng Bạc',
        province: 'Hà Nội',
      }) as unknown,
      buyerNote: undefined,
      items: [{ artworkId: 'w1', quantity: 1 }],
    });
  });

  it('409: hiện danh sách tác phẩm không mua được', async () => {
    mocks.create.mockRejectedValue(
      new ApiError(409, 'Một số tác phẩm không còn mua được', [
        'Phố cổ: Tác phẩm đã hết hàng',
        'Hoa sen: Giá tác phẩm vừa thay đổi',
      ]),
    );
    renderAt(<CheckoutPage />, '/checkout', { pathname: '/checkout', state: buyNow });
    await userEvent.type(screen.getByLabelText('Địa chỉ (số nhà, đường)'), '1 Hàng Bạc');
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng và thanh toán' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Một số tác phẩm không còn mua được');
    expect(alert).toHaveTextContent('Hoa sen: Giá tác phẩm vừa thay đổi');
  });
});

describe('OrderDetailPage', () => {
  it('đang giữ hàng → hỏi lại → hiện nút thanh toán và đếm ngược', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const awaiting = order({
      stage: 'awaiting_payment',
      payment: {
        mode: 'mock',
        status: 'pending',
        amount: 2_000_000,
        checkoutUrl: 'http://x/payments/mock/o1',
        qrCode: null,
        orderCode: 100001,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        paidAt: null,
      },
    });
    mocks.getOrder.mockResolvedValueOnce(order()).mockResolvedValue(awaiting);
    renderAt(<OrderDetailPage />, '/orders/:id', { pathname: '/orders/o1' });
    expect(await screen.findByText('Đang giữ tác phẩm cho bạn…')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(await screen.findByRole('button', { name: 'Thanh toán ngay' })).toBeInTheDocument();
    expect(screen.getByText(/Tác phẩm được giữ thêm \d+:\d\d/)).toBeInTheDocument();
    expect(screen.getByText(/Chế độ thanh toán thử/)).toBeInTheDocument();
  });

  it('quay về từ PayOS (?payment=return) thì hỏi lại PayOS', async () => {
    mocks.refresh.mockResolvedValue(
      order({ status: 'paid', stage: 'paid', paidAt: new Date().toISOString() }),
    );
    renderAt(<OrderDetailPage />, '/orders/:id', '/orders/o1?payment=return');
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledWith('o1'));
    expect(await screen.findByText(/Đã thanh toán lúc/)).toBeInTheDocument();
  });

  it('đơn đã hủy hiện lý do', async () => {
    mocks.getOrder.mockResolvedValue(
      order({ status: 'cancelled', stage: 'cancelled', cancelReason: 'Hết hạn thanh toán' }),
    );
    renderAt(<OrderDetailPage />, '/orders/:id', { pathname: '/orders/o1' });
    expect(await screen.findByText(/Đơn đã hủy: Hết hạn thanh toán/)).toBeInTheDocument();
  });
});

describe('VNPay', () => {
  const vnpayAwaiting = order({
    stage: 'awaiting_payment',
    payment: {
      mode: 'vnpay',
      status: 'pending',
      amount: 2_000_000,
      checkoutUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=100002',
      qrCode: null,
      orderCode: 100002,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      paidAt: null,
    },
  });

  it('trang return gửi đúng tham số vnp_* rồi mở đơn kèm kết quả', async () => {
    mocks.vnpayReturn.mockResolvedValue({
      orderId: 'o1',
      success: false,
      message: 'Tài khoản không đủ số dư. Bạn có thể thanh toán lại.',
    });
    renderAt(
      <VnpayReturnPage />,
      '/payments/vnpay/return',
      '/payments/vnpay/return?vnp_TxnRef=100001&vnp_ResponseCode=51&vnp_SecureHash=abc&utm=x',
    );
    expect(screen.getByText('Đang xác nhận kết quả thanh toán…')).toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.vnpayReturn).toHaveBeenCalledWith({
        vnp_TxnRef: '100001',
        vnp_ResponseCode: '51',
        vnp_SecureHash: 'abc',
      }),
    );
    expect(await screen.findByTestId('where')).toHaveTextContent(
      '/orders/o1{"paymentNotice":{"ok":false,"text":"Tài khoản không đủ số dư. Bạn có thể thanh toán lại."}}',
    );
  });

  it('trang return: chữ ký sai thì báo lỗi', async () => {
    mocks.vnpayReturn.mockRejectedValue(new ApiError(400, 'Chữ ký VNPay không hợp lệ'));
    renderAt(<VnpayReturnPage />, '/payments/vnpay/return', '/payments/vnpay/return?vnp_TxnRef=1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Chữ ký VNPay không hợp lệ');
    expect(screen.getByRole('link', { name: 'Xem đơn mua' })).toHaveAttribute('href', '/orders');
  });

  it('đơn VNPay: nút "Thanh toán qua VNPay" và thông báo lần trước thất bại', async () => {
    mocks.getOrder.mockResolvedValue(vnpayAwaiting);
    renderAt(<OrderDetailPage />, '/orders/:id', {
      pathname: '/orders/o1',
      state: { paymentNotice: { ok: false, text: 'Tài khoản không đủ số dư.' } },
    });
    const link = await screen.findByRole('link', { name: 'Thanh toán qua VNPay' });
    expect(link).toHaveAttribute('href', vnpayAwaiting.payment!.checkoutUrl);
    expect(screen.getByRole('alert')).toHaveTextContent('Tài khoản không đủ số dư.');
    expect(screen.queryByRole('button', { name: 'Tôi đã thanh toán' })).not.toBeInTheDocument();
  });
});

describe('ShipDialog', () => {
  const so = { id: 's1', orderNumber: 'ART-1' } as SellerOrder;

  it('bắt nhập mã vận đơn rồi gửi đúng đơn vị đã chọn', async () => {
    mocks.ship.mockResolvedValue({});
    const onDone = vi.fn();
    renderAt(<ShipDialog order={so} onClose={() => {}} onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận đã gửi' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Mã vận đơn từ 3 ký tự');
    await userEvent.selectOptions(screen.getByLabelText('Đơn vị vận chuyển'), 'Viettel Post');
    await userEvent.type(screen.getByLabelText('Mã vận đơn'), 'VTP123456');
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận đã gửi' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocks.ship).toHaveBeenCalledWith('s1', {
      carrier: 'Viettel Post',
      trackingNumber: 'VTP123456',
    });
  });
});
