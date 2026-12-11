import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPage } from '../admin/AdminPage';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import type { User } from '../lib/types';
import { CheckoutPage } from './CheckoutPage';
import { InvoicePayPage } from './InvoicePayPage';
import { InvoiceEditorPage, InvoicesPage } from './InvoicesPage';
import { OrderDetailPage } from './OrderDetailPage';
import { PayoutsPage } from './PayoutsPage';
import { PromotionsPage } from './PromotionsPage';
import type { Invoice, Order, PayoutSummary } from './types';

const m = vi.hoisted(() => ({
  getCart: vi.fn(),
  create: vi.fn(),
  getOrder: vi.fn(),
  requestRefund: vi.fn(),
  preview: vi.fn(),
  promoList: vi.fn(),
  promoCreate: vi.fn(),
  promoUpdate: vi.fn(),
  invGet: vi.fn(),
  invList: vi.fn(),
  invCreate: vi.fn(),
  invUpdate: vi.fn(),
  invSend: vi.fn(),
  invView: vi.fn(),
  invPay: vi.fn(),
  summary: vi.fn(),
  payoutList: vi.fn(),
  payoutRequest: vi.fn(),
  saveAccount: vi.fn(),
  refunds: vi.fn(),
  attention: vi.fn(),
  completeRefund: vi.fn(),
  listMine: vi.fn(),
}));

vi.mock('./commerce-api', () => ({
  cartApi: { get: m.getCart },
  ordersApi: {
    create: m.create,
    get: m.getOrder,
    requestRefund: m.requestRefund,
    refreshPayment: vi.fn(),
    cancel: vi.fn(),
  },
  paymentsApi: {},
  sellerOrdersApi: { deliver: vi.fn() },
  promotionsApi: {
    preview: m.preview,
    list: m.promoList,
    create: m.promoCreate,
    update: m.promoUpdate,
  },
  invoicesApi: {
    list: m.invList,
    get: m.invGet,
    create: m.invCreate,
    update: m.invUpdate,
    send: m.invSend,
    cancel: vi.fn(),
    view: m.invView,
    pay: m.invPay,
    refreshPayment: vi.fn(),
  },
  payoutsApi: {
    summary: m.summary,
    list: m.payoutList,
    request: m.payoutRequest,
    saveAccount: m.saveAccount,
  },
  adminApi: {
    refunds: m.refunds,
    refundAttention: m.attention,
    completeRefund: m.completeRefund,
    payouts: vi.fn().mockResolvedValue({ items: [] }),
  },
}));
vi.mock('../artworks/artworks-api', () => ({ artworksApi: { listMine: m.listMine } }));

const userOf = (role: User['role']) =>
  ({ id: 'u1', fullName: 'Người Mua', phone: '0912345678', role }) as User;

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + JSON.stringify(loc.state ?? null)}</p>;
}

function renderAt(
  ui: ReactNode,
  path: string,
  initial: string | { pathname: string; state?: unknown },
  role: User['role'] = 'collector',
) {
  return render(
    <AuthContext.Provider
      value={{ user: userOf(role), status: 'authenticated' } as unknown as AuthContextValue}
    >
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
  orderNumber: 'ART-20261208-000001',
  status: 'paid',
  stage: 'paid',
  subtotalAmount: 2_000_000,
  discountAmount: 200_000,
  promotionCode: 'TET',
  refund: null,
  shippingAmount: 0,
  totalAmount: 1_800_000,
  shippingAddress: {
    fullName: 'Người Mua',
    phone: '0912345678',
    line1: '1 Hàng Bạc',
    province: 'Hà Nội',
  },
  buyerNote: null,
  createdAt: new Date().toISOString(),
  paymentExpiresAt: new Date().toISOString(),
  paidAt: new Date().toISOString(),
  cancelledAt: null,
  cancelReason: null,
  itemCount: 1,
  payment: null,
  sellerOrders: [
    {
      id: 's1',
      orderId: 'o1',
      orderNumber: 'ART-20261208-000001',
      seller: { id: 'a1', displayName: 'Lan', slug: 'lan' },
      status: 'confirmed',
      subtotalAmount: 2_000_000,
      shippingAmount: 0,
      platformFeeAmount: 180_000,
      sellerNetAmount: 1_620_000,
      carrier: null,
      trackingNumber: null,
      shippedAt: null,
      deliveredAt: null,
      createdAt: new Date().toISOString(),
      paidAt: new Date().toISOString(),
      items: [
        {
          artworkId: 'w1',
          title: 'Phố cổ',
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

const invoice = (over: Partial<Invoice> = {}): Invoice => ({
  id: 'i1',
  invoiceNumber: 'INV-20261208-000001',
  status: 'sent',
  seller: { id: 'a1', displayName: 'Lan', slug: 'lan' },
  customerName: 'Chị Hoa',
  customerEmail: 'hoa@example.com',
  buyerId: null,
  items: [
    {
      id: 'l1',
      artworkId: null,
      description: 'Vẽ chân dung',
      unitPrice: 1_500_000,
      quantity: 1,
      lineTotal: 1_500_000,
    },
  ],
  subtotalAmount: 1_500_000,
  discountAmount: 0,
  totalAmount: 1_500_000,
  note: 'Giao tranh tại xưởng',
  dueAt: null,
  sentAt: new Date().toISOString(),
  paidAt: null,
  createdAt: new Date().toISOString(),
  payUrl: 'http://localhost:5173/invoices/i1',
  payment: null,
  ...over,
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('Mã giảm giá khi đặt hàng', () => {
  const buyNow = {
    buyNow: {
      artworkId: 'w1',
      title: 'Phố cổ',
      coverImageUrl: null,
      unitPrice: 2_000_000,
      sellerName: 'Lan',
      quantity: 1,
    },
  };
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  });

  it('áp mã: hiện số tiền giảm, gửi mã khi đặt; mã sai thì báo lỗi', async () => {
    m.preview.mockRejectedValueOnce(new ApiError(400, 'Mã SAI không tồn tại hoặc đã tắt'));
    m.preview.mockResolvedValueOnce({
      code: 'TET',
      description: 'Tết giảm 10%',
      sellerId: 'a1',
      subtotal: 2_000_000,
      eligibleSubtotal: 2_000_000,
      discountAmount: 200_000,
      totalAmount: 1_800_000,
    });
    m.create.mockResolvedValue(order());
    renderAt(<CheckoutPage />, '/checkout', { pathname: '/checkout', state: buyNow });

    const input = screen.getByLabelText('Mã giảm giá');
    await userEvent.type(input, 'sai');
    expect(input).toHaveValue('SAI');
    await userEvent.click(screen.getByRole('button', { name: 'Áp dụng' }));
    expect(await screen.findByText('Mã SAI không tồn tại hoặc đã tắt')).toBeInTheDocument();

    await userEvent.clear(input);
    await userEvent.type(input, 'tet{Enter}');
    expect(await screen.findByText('Tết giảm 10%')).toBeInTheDocument();
    expect(m.preview).toHaveBeenLastCalledWith('TET', [{ artworkId: 'w1', quantity: 1 }]);
    expect(screen.getByText('−200.000 ₫')).toBeInTheDocument();
    expect(screen.getByText('1.800.000 ₫')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Địa chỉ (số nhà, đường)'), '1 Hàng Bạc');
    await userEvent.click(screen.getByRole('button', { name: 'Đặt hàng và thanh toán' }));
    await waitFor(() => expect(m.create).toHaveBeenCalled());
    expect(m.create.mock.calls[0][0]).toMatchObject({ promotionCode: 'TET' });
  });
});

describe('Hoàn tiền đơn đã thanh toán', () => {
  it('hiện giảm giá; gửi yêu cầu hoàn kèm tài khoản rồi hiện trạng thái chờ', async () => {
    m.getOrder.mockResolvedValue(order());
    m.requestRefund.mockResolvedValue(
      order({
        refund: {
          id: 'r1',
          status: 'pending',
          amount: 1_800_000,
          reason: 'Đổi ý',
          rejectionReason: null,
          bankTransferRef: null,
          createdAt: new Date().toISOString(),
          processedAt: null,
        },
      }),
    );
    renderAt(<OrderDetailPage />, '/orders/:id', '/orders/o1');
    expect(await screen.findByText('Giảm giá (TET)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hủy đơn và hoàn tiền' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gửi yêu cầu hoàn tiền' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('lý do');
    await userEvent.type(within(dialog).getByLabelText('Lý do'), 'Đổi ý không mua nữa');
    await userEvent.type(within(dialog).getByLabelText('Ngân hàng nhận tiền'), 'Vietcombank');
    await userEvent.type(within(dialog).getByLabelText('Số tài khoản'), '0123456789');
    await userEvent.type(within(dialog).getByLabelText('Tên chủ tài khoản'), 'NGUYEN VAN A');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gửi yêu cầu hoàn tiền' }));
    await waitFor(() =>
      expect(m.requestRefund).toHaveBeenCalledWith('o1', {
        reason: 'Đổi ý không mua nữa',
        account: {
          bankName: 'Vietcombank',
          accountNumber: '0123456789',
          accountName: 'NGUYEN VAN A',
        },
      }),
    );
    expect(await screen.findByText(/Đã gửi yêu cầu hủy đơn và hoàn/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy đơn và hoàn tiền' })).not.toBeInTheDocument();
  });

  it('đã gửi hàng thì không có nút hoàn tiền', async () => {
    const o = order();
    o.sellerOrders[0].status = 'shipped';
    m.getOrder.mockResolvedValue(o);
    renderAt(<OrderDetailPage />, '/orders/:id', '/orders/o1');
    await screen.findByText('Giảm giá (TET)');
    expect(screen.queryByRole('button', { name: 'Hủy đơn và hoàn tiền' })).not.toBeInTheDocument();
  });
});

describe('Khuyến mãi (nghệ sĩ)', () => {
  it('liệt kê, tạo mã mới, bật / tắt', async () => {
    const p = {
      id: 'p1',
      code: 'TET',
      description: null,
      sellerId: 'u1',
      discountType: 'percent' as const,
      discountValue: 10,
      minOrderAmount: 0,
      maxDiscountAmount: 100_000,
      startsAt: new Date().toISOString(),
      endsAt: null,
      maxUses: null,
      maxUsesPerUser: 1,
      usedCount: 3,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    m.promoList.mockResolvedValue({ items: [p] });
    m.promoCreate.mockResolvedValue({ ...p, id: 'p2', code: 'HE2027' });
    m.promoUpdate.mockResolvedValue({ ...p, isActive: false });
    renderAt(<PromotionsPage />, '/', '/', 'seller');
    expect(await screen.findByText('Giảm 10% (tối đa 100.000 ₫)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Tắt mã TET' }));
    expect(m.promoUpdate).toHaveBeenCalledWith('p1', { isActive: false });
    expect(await screen.findByText('Đã tắt')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Tạo mã' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Mã'), 'he 2027');
    await userEvent.selectOptions(within(dialog).getByLabelText('Kiểu giảm'), 'fixed');
    await userEvent.clear(within(dialog).getByLabelText('Số tiền giảm'));
    await userEvent.type(within(dialog).getByLabelText('Số tiền giảm'), '30000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tạo mã' }));
    await waitFor(() =>
      expect(m.promoCreate).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'HE2027', discountType: 'fixed', discountValue: 30_000 }),
      ),
    );
  });
});

describe('Hóa đơn', () => {
  beforeEach(() => {
    m.listMine.mockResolvedValue({ items: [{ id: 'w9', title: 'Hoa sen', price: 900_000 }] });
  });

  it('danh sách: thẻ tổng quan, tìm kiếm, quá hạn, sao chép link, bấm dòng mở hóa đơn', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    m.invList.mockResolvedValue({
      items: [
        invoice({ dueAt: '2020-01-01T00:00:00.000Z' }),
        invoice({
          id: 'i2',
          invoiceNumber: 'INV-20261208-000002',
          status: 'paid',
          customerName: 'Anh Minh',
          customerEmail: 'minh@example.com',
          paidAt: new Date().toISOString(),
        }),
      ],
      total: 2,
      page: 1,
      pageSize: 20,
      counts: { draft: 3, sent: 1, paid: 1, cancelled: 0 },
      amounts: { draft: 0, sent: 1_500_000, paid: 1_500_000, cancelled: 0 },
    });
    renderAt(<InvoicesPage />, '/studio/invoices', '/studio/invoices', 'seller');
    const pending = (await screen.findByText('Đang chờ khách trả')).parentElement!;
    expect(pending).toHaveTextContent('1.500.000');
    expect(pending).toHaveTextContent('1 hóa đơn đã gửi');
    expect(screen.getByText('Bản nháp').parentElement).toHaveTextContent('3');
    expect(screen.getByText(/Quá hạn/)).toBeInTheDocument();

    // Tìm trên server (mọi trang), sau khi gõ xong.
    await userEvent.type(screen.getByLabelText('Tìm hóa đơn'), ' minh ');
    await waitFor(() =>
      expect(m.invList).toHaveBeenLastCalledWith(
        { status: undefined, q: 'minh', page: 1, pageSize: 20 },
        expect.anything(),
      ),
    );
    await userEvent.clear(screen.getByLabelText('Tìm hóa đơn'));
    await waitFor(() =>
      expect(m.invList).toHaveBeenLastCalledWith(
        { status: undefined, q: '', page: 1, pageSize: 20 },
        expect.anything(),
      ),
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Sao chép link thanh toán INV-20261208-000001' }),
    );
    expect(writeText).toHaveBeenCalledWith('http://localhost:5173/invoices/i1');

    await userEvent.click(screen.getByText('Anh Minh'));
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toContain('/studio/invoices/i2'),
    );
  });

  it('lập hóa đơn: chọn tác phẩm điền sẵn mô tả + giá, lưu và gửi', async () => {
    m.invCreate.mockResolvedValue(invoice({ status: 'draft' }));
    m.invSend.mockResolvedValue(invoice());
    renderAt(<InvoiceEditorPage />, '/studio/invoices/new', '/studio/invoices/new', 'seller');
    await userEvent.type(screen.getByLabelText('Tên khách'), 'Chị Hoa');
    await userEvent.type(screen.getByLabelText('Email'), 'hoa@example.com');
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Hoa sen' })).toBeInTheDocument(),
    );
    await userEvent.selectOptions(screen.getByLabelText('Tác phẩm'), 'w9');
    expect(screen.getByLabelText('Mô tả')).toHaveValue('Hoa sen');
    expect(screen.getByLabelText('Đơn giá dòng 1')).toHaveValue('900.000');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu và gửi cho khách' }));
    await waitFor(() => expect(m.invSend).toHaveBeenCalledWith('i1'));
    expect(m.invCreate.mock.calls[0][0]).toMatchObject({
      customerName: 'Chị Hoa',
      customerEmail: 'hoa@example.com',
      items: [{ artworkId: 'w9', description: 'Hoa sen', unitPrice: 900_000, quantity: 1 }],
    });
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toContain('/studio/invoices/i1'),
    );
  });

  it('khách mở link: xem chi tiết, bấm thanh toán (giả lập) chuyển sang trang giả lập', async () => {
    m.invView.mockResolvedValue(invoice());
    m.invPay.mockResolvedValue(
      invoice({
        payment: {
          mode: 'mock',
          status: 'pending',
          amount: 1_500_000,
          checkoutUrl: 'http://localhost:5173/payments/mock/invoice/i1',
          qrCode: null,
          orderCode: 1,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          paidAt: null,
        },
      }),
    );
    renderAt(<InvoicePayPage />, '/invoices/:id', '/invoices/i1');
    expect(await screen.findByText('Vẽ chân dung')).toBeInTheDocument();
    expect(screen.getByText('Giao tranh tại xưởng')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Thanh toán ngay' }));
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toContain('/payments/mock/invoice/i1'),
    );
  });

  it('hóa đơn đã trả: không còn nút thanh toán', async () => {
    m.invView.mockResolvedValue(invoice({ status: 'paid', paidAt: new Date().toISOString() }));
    renderAt(<InvoicePayPage />, '/invoices/:id', '/invoices/i1');
    expect(await screen.findByText(/Cảm ơn bạn!/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thanh toán ngay' })).not.toBeInTheDocument();
  });
});

describe('Doanh thu', () => {
  const summary = (over: Partial<PayoutSummary> = {}): PayoutSummary => ({
    account: null,
    holdDays: 3,
    minAmount: 50_000,
    feePercent: 10,
    available: {
      amount: 540_000,
      items: [
        {
          source: 'order',
          id: 's1',
          number: 'ART-1',
          amount: 540_000,
          settledAt: new Date().toISOString(),
          availableAt: new Date().toISOString(),
        },
      ],
    },
    onHold: { amount: 0, items: [] },
    inProgressAmount: 0,
    paidOutAmount: 0,
    ...over,
  });

  it('chưa có tài khoản: không rút được; thêm tài khoản rồi rút', async () => {
    m.summary.mockResolvedValueOnce(summary());
    m.summary.mockResolvedValue(
      summary({
        account: {
          bankBin: '970436',
          bankName: 'Vietcombank',
          accountNumber: '0011002233',
          accountName: 'LAN',
          isVerified: false,
          updatedAt: new Date().toISOString(),
        },
      }),
    );
    m.payoutList.mockResolvedValue({ items: [] });
    m.saveAccount.mockResolvedValue({});
    m.payoutRequest.mockResolvedValue({});
    vi.stubGlobal('confirm', () => true);
    renderAt(<PayoutsPage />, '/', '/', 'seller');
    const withdraw = await screen.findByRole('button', { name: 'Rút tiền' });
    expect(withdraw).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Thêm tài khoản' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Số tài khoản'), '0011002233');
    await userEvent.type(within(dialog).getByLabelText(/Tên chủ tài khoản/), 'LAN');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(m.saveAccount).toHaveBeenCalledWith({
        bankBin: '970436',
        bankName: 'Vietcombank',
        accountNumber: '0011002233',
        accountName: 'LAN',
      }),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rút tiền' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Rút tiền' }));
    expect(m.payoutRequest).toHaveBeenCalled();
  });
});

describe('Quản trị', () => {
  it('admin ghi nhận đã hoàn tiền kèm mã giao dịch', async () => {
    m.attention.mockResolvedValue([]);
    m.refunds.mockResolvedValue({
      items: [
        {
          id: 'r1',
          status: 'pending',
          amount: 1_800_000,
          reason: 'Đổi ý',
          refundAccount: { bankName: 'Vietcombank', accountNumber: '0123', accountName: 'A' },
          bankTransferRef: null,
          rejectionReason: null,
          requestedBy: 'u9',
          createdAt: new Date().toISOString(),
          processedAt: null,
          target: { type: 'order', id: 'o1', number: 'ART-1', buyerId: 'u9' },
        },
      ],
    });
    m.completeRefund.mockResolvedValue({});
    renderAt(<AdminPage />, '/admin', '/admin?tab=refunds', 'admin');
    expect(await screen.findByText('Đơn ART-1')).toBeInTheDocument();
    expect(screen.getByText(/Vietcombank · 0123 · A/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Đã chuyển khoản hoàn' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Mã giao dịch chuyển khoản'), 'FT123');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận đã hoàn' }));
    await waitFor(() => expect(m.completeRefund).toHaveBeenCalledWith('r1', 'FT123'));
  });
});
