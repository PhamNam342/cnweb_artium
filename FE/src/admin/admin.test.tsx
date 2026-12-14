import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import type { User } from '../lib/types';
import { ReportButton } from '../social/ReportDialog';
import type {
  AdminUser,
  AdminUserDetail,
  ReportGroup,
  SalesStats,
  UserStats,
  VerificationItem,
} from './admin-api';
import { AdminPage } from './AdminPage';
import { AdminUserPage } from './AdminUserPage';
import { compact, niceMax, shortDate } from '../components/charts/chart-utils';

const u = vi.hoisted(() => ({
  list: vi.fn(),
  stats: vi.fn(),
  get: vi.fn(),
  setStatus: vi.fn(),
  setRole: vi.fn(),
  verifications: vi.fn(),
  review: vi.fn(),
}));
const st = vi.hoisted(() => ({ sales: vi.fn(), artworks: vi.fn(), reports: vi.fn() }));
const mo = vi.hoisted(() => ({
  reports: vi.fn(),
  reportsFor: vi.fn(),
  resolve: vi.fn(),
  artworks: vi.fn(),
  moderateArtwork: vi.fn(),
  moderateEvent: vi.fn(),
}));
const rp = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('./admin-api', async (orig) => ({
  ...(await orig<typeof import('./admin-api')>()),
  adminUsersApi: u,
  adminStatsApi: st,
  moderationApi: mo,
  reportsApi: rp,
}));
vi.mock('../commerce/commerce-api', () => ({
  adminApi: {
    refunds: vi.fn().mockResolvedValue({ items: [] }),
    refundAttention: vi.fn().mockResolvedValue([]),
    payouts: vi.fn().mockResolvedValue({ items: [] }),
  },
}));

afterEach(() => vi.clearAllMocks());

const admin = { id: 'a1', fullName: 'Quản trị', role: 'admin' } as User;

function Where() {
  const loc = useLocation();
  return (
    <p data-testid="where">
      {loc.pathname}
      {loc.search}
    </p>
  );
}

function renderAt(ui: ReactNode, path: string, initial: string, user: User | null = admin) {
  return render(
    <AuthContext.Provider
      value={{ user, status: user ? 'authenticated' : 'anonymous' } as unknown as AuthContextValue}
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

const page = <T,>(items: T[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: 1,
});

const days = <K extends string>(n: number, f: (i: number) => Record<K, number>) =>
  Array.from({ length: n }, (_, i) => ({
    date: `2026-12-${String(i + 5).padStart(2, '0')}`,
    ...f(i),
  })) as ({ date: string } & Record<K, number>)[];

const sales = (over: Partial<SalesStats> = {}): SalesStats => ({
  days: 7,
  gmv: 25_000_000,
  paidOrders: 5,
  averageOrderValue: 5_000_000,
  platformFee: 2_500_000,
  refunded: 0,
  buyers: 4,
  pending: {
    refunds: 2,
    refundAmount: 3_000_000,
    payouts: 0,
    payoutAmount: 0,
    awaitingPayment: 1,
    lateShipments: 1,
  },
  daily: days(7, (i) => ({ orders: i % 2, gmv: (i % 2) * 5_000_000 })),
  topSellers: [
    { sellerId: 's1', displayName: 'Xưởng Lan', slug: 'xuong-lan', orders: 3, revenue: 15_000_000 },
  ],
  ...over,
});
const users = (): UserStats => ({
  total: 120,
  byRole: { collector: 100, seller: 18, admin: 2 },
  suspended: 1,
  newInPeriod: 9,
  activeLast7Days: 40,
  pendingVerification: 3,
  daily: days(7, (i) => ({ signups: i })),
});

const userItem = (over: Partial<AdminUser> = {}): AdminUser => ({
  id: 'u1',
  email: 'lan@artium.vn',
  fullName: 'Nguyễn Thị Lan',
  avatarUrl: null,
  role: 'seller',
  status: 'active',
  emailVerified: true,
  createdAt: '2026-10-01T00:00:00.000Z',
  lastLoginAt: '2026-12-10T00:00:00.000Z',
  suspendedAt: null,
  seller: {
    id: 'p1',
    slug: 'xuong-lan',
    displayName: 'Xưởng Lan',
    profileType: 'individual',
    verificationStatus: 'pending',
  },
  ...over,
});

const verification = (over: Partial<VerificationItem> = {}): VerificationItem => ({
  profileId: 'p1',
  userId: 'u1',
  slug: 'xuong-lan',
  displayName: 'Xưởng Lan',
  profileType: 'individual',
  avatarUrl: null,
  bio: 'Vẽ lụa từ 2010.',
  location: 'Hà Nội',
  socialLinks: { instagram: 'https://instagram.com/lan' },
  websites: [{ title: 'Portfolio', url: 'https://lan.vn', type: 'portfolio' }],
  taxCode: '0123456789',
  verificationStatus: 'pending',
  verificationNote: null,
  verificationRequestedAt: '2026-12-09T02:00:00.000Z',
  verifiedAt: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  owner: { email: 'lan@artium.vn', fullName: 'Nguyễn Thị Lan', status: 'active' },
  ...over,
});

const detail = (over: Partial<AdminUserDetail> = {}): AdminUserDetail => ({
  ...userItem(),
  phone: null,
  city: 'Hà Nội',
  suspensionReason: null,
  hasPassword: true,
  linkedProviders: ['google'],
  onboardingCompleted: true,
  sellerProfile: verification(),
  history: [],
  ...over,
});

const group = (over: Partial<ReportGroup> = {}): ReportGroup => ({
  targetType: 'artwork',
  targetId: 'w1',
  reportCount: 3,
  reasons: { copyright: 2, spam: 1 },
  firstReportedAt: '2026-12-08T00:00:00.000Z',
  lastReportedAt: '2026-12-10T00:00:00.000Z',
  status: 'open',
  resolution: null,
  resolutionNote: null,
  resolvedAt: null,
  target: {
    title: 'Hoa sen chép',
    subtitle: 'Tác phẩm',
    imageUrl: null,
    url: '/artworks/w1',
    owner: { id: 'u9', fullName: 'Kẻ chép tranh', sellerSlug: 'ke-chep', isActive: true },
    hidden: false,
    exists: true,
  },
  ...over,
});

describe('Biểu đồ', () => {
  it('định dạng trục', () => {
    expect(niceMax(0)).toBe(4);
    expect(niceMax(13)).toBe(20);
    expect(niceMax(4_200_000)).toBe(5_000_000);
    expect(compact(1_250_000)).toBe('1,3tr');
    expect(compact(12_000)).toBe('12k');
    expect(compact(2.5)).toBe('2,5');
    expect(shortDate('2026-12-05')).toBe('05/12');
  });
});

describe('Trang quản trị', () => {
  it('Tổng quan: chỉ số, việc cần xử lý dẫn tới đúng mục, đổi kỳ thống kê', async () => {
    st.sales.mockResolvedValue(sales());
    u.stats.mockResolvedValue(users());
    st.artworks.mockResolvedValue({
      total: 300,
      public: 250,
      drafts: 40,
      hidden: 2,
      soldOut: 10,
      newInPeriod: 12,
      daily: days(7, () => ({ published: 1 })),
    });
    st.reports.mockRejectedValue(new ApiError(503, 'Dịch vụ cộng đồng đang bảo trì'));
    u.verifications.mockResolvedValue(page([verification()]));
    renderAt(<AdminPage />, '/admin', '/admin');

    expect(await screen.findByText('25tr ₫')).toBeInTheDocument();
    expect(screen.getByText('Doanh thu sàn (GMV)')).toBeInTheDocument();
    expect(screen.getByText('9')).toBeInTheDocument();
    // Dịch vụ lỗi chỉ ảnh hưởng ô của nó
    expect(screen.getByText('Báo cáo đang mở').previousSibling).toHaveTextContent('—');
    expect(
      screen.getByRole('img', { name: /Giá trị đơn đã thanh toán, tổng 15\.000\.000/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xưởng Lan' })).toHaveAttribute(
      'href',
      '/artists/xuong-lan',
    );
    expect(screen.getByText(/1 đơn đã thanh toán quá 3 ngày/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: '7 ngày' }));
    await waitFor(() => expect(st.sales).toHaveBeenLastCalledWith(7, expect.anything()));

    await userEvent.click(screen.getByRole('button', { name: /Nghệ sĩ chờ xác minh/ }));
    expect(
      await screen.findByRole('tab', { name: 'Xác minh nghệ sĩ', selected: true }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Vẽ lụa từ 2010.')).toBeInTheDocument();
  });

  it('Người dùng: tìm, lọc bị khóa, mở chi tiết', async () => {
    u.list.mockResolvedValue(page([userItem()]));
    renderAt(<AdminPage />, '/admin', '/admin?tab=users');
    expect(await screen.findByText('lan@artium.vn')).toBeInTheDocument();
    expect(screen.getByText('@xuong-lan')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Bị khóa' }));
    await waitFor(() =>
      expect(u.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'suspended', role: undefined, page: 1 }),
        expect.anything(),
      ),
    );
    await userEvent.type(screen.getByRole('searchbox', { name: 'Tìm tên, email, nghệ sĩ' }), 'lan');
    await waitFor(() =>
      expect(u.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'lan' }),
        expect.anything(),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Nguyễn Thị Lan' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/users/u1');
  });

  it('Chi tiết người dùng: khóa cần lý do, sau khi khóa hiện lý do + lịch sử', async () => {
    u.get.mockResolvedValue(detail());
    u.setStatus.mockResolvedValue(
      detail({
        status: 'suspended',
        suspendedAt: '2026-12-11T00:00:00.000Z',
        suspensionReason: 'Bán tranh giả',
        history: [
          {
            id: 'h1',
            action: 'user.suspended',
            targetType: 'user',
            targetId: 'u1',
            summary: 'Khóa tài khoản lan@artium.vn: Bán tranh giả',
            createdAt: '2026-12-11T00:00:00.000Z',
            admin: { id: 'a1', fullName: 'Quản trị', email: 'ad@artium.vn' },
          },
        ],
      }),
    );
    renderAt(<AdminUserPage />, '/admin/users/:id', '/admin/users/u1');
    expect(await screen.findByRole('heading', { name: 'Nguyễn Thị Lan' })).toBeInTheDocument();
    expect(screen.getByText('Mật khẩu, Google')).toBeInTheDocument();
    expect(screen.getByText('0123456789')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Khóa tài khoản' }));
    const dialog = screen.getByRole('dialog', { name: 'Khóa tài khoản' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Khóa tài khoản' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Nhập lý do khóa');
    expect(u.setStatus).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByLabelText(/Lý do khóa/), 'Bán tranh giả');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Khóa tài khoản' }));
    await waitFor(() =>
      expect(u.setStatus).toHaveBeenCalledWith('u1', 'suspended', 'Bán tranh giả'),
    );
    expect(await screen.findByText(/Đã khóa tài khoản và thu hồi/)).toBeInTheDocument();
    expect(screen.getByText(/— Bán tranh giả\. Người này không đăng nhập/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở khóa' })).toBeInTheDocument();
    expect(screen.getByText(/Khóa tài khoản lan@artium.vn: Bán tranh giả/)).toBeInTheDocument();
  });

  it('Chi tiết: không tự khóa / đổi vai trò của chính mình', async () => {
    u.get.mockResolvedValue(detail({ id: 'a1', role: 'admin', sellerProfile: null }));
    renderAt(<AdminUserPage />, '/admin/users/:id', '/admin/users/a1');
    expect(await screen.findByRole('heading', { name: 'Nguyễn Thị Lan' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Khóa tài khoản' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đổi vai trò' })).not.toBeInTheDocument();
  });

  it('Xác minh: từ chối bắt buộc lý do, duyệt thì tải lại hàng chờ', async () => {
    u.verifications.mockResolvedValue(page([verification()]));
    u.review.mockResolvedValue(verification({ verificationStatus: 'rejected' }));
    renderAt(<AdminPage />, '/admin', '/admin?tab=verifications');
    expect(await screen.findByRole('link', { name: 'Xưởng Lan' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Portfolio' })).toHaveAttribute(
      'href',
      'https://lan.vn',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    const dialog = screen.getByRole('dialog', { name: 'Từ chối xác minh' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Từ chối' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Nhập lý do từ chối');
    await userEvent.type(within(dialog).getByLabelText(/Lý do từ chối/), 'Thiếu ảnh tác phẩm');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Từ chối' }));
    await waitFor(() =>
      expect(u.review).toHaveBeenCalledWith('p1', 'rejected', 'Thiếu ảnh tác phẩm'),
    );
    expect(await screen.findByText(/Đã từ chối Xưởng Lan/)).toBeInTheDocument();
    expect(u.verifications).toHaveBeenCalledTimes(2);
  });

  it('Kiểm duyệt: xử lý báo cáo tác phẩm = ẩn ở catalog rồi đóng báo cáo', async () => {
    mo.reports.mockResolvedValue(page([group()]));
    mo.reportsFor.mockResolvedValue({
      target: group().target,
      reports: [
        {
          id: 'r1',
          reason: 'copyright',
          note: 'Tranh của tôi',
          status: 'open',
          createdAt: '2026-12-10T00:00:00.000Z',
          reporter: { id: 'x', fullName: 'Bình', email: null },
        },
      ],
    });
    mo.moderateArtwork.mockResolvedValue({});
    mo.resolve.mockResolvedValue({ resolved: 3 });
    renderAt(<AdminPage />, '/admin', '/admin?tab=moderation');

    expect(await screen.findByRole('link', { name: 'Hoa sen chép' })).toBeInTheDocument();
    expect(screen.getByText('Vi phạm bản quyền · 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Xem báo cáo' }));
    expect(await screen.findByText('“Tranh của tôi”')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Đóng', { selector: 'button' }));

    await userEvent.click(screen.getByRole('button', { name: 'Xử lý' }));
    const dialog = screen.getByRole('dialog', { name: 'Xử lý báo cáo' });
    expect(within(dialog).getByRole('radio', { name: /Ẩn tác phẩm/ })).toBeChecked();
    expect(
      within(dialog).getByRole('radio', { name: /Khóa tài khoản Kẻ chép tranh/ }),
    ).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Lý do/), 'Vi phạm bản quyền');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() =>
      expect(mo.resolve).toHaveBeenCalledWith({
        targetType: 'artwork',
        targetId: 'w1',
        resolution: 'content_hidden',
        note: 'Vi phạm bản quyền',
      }),
    );
    expect(mo.moderateArtwork).toHaveBeenCalledWith('w1', true, 'Vi phạm bản quyền');
    expect(await screen.findByText(/đã đóng 3 báo cáo/)).toBeInTheDocument();
  });

  it('Kiểm duyệt: khóa người đăng bình luận; "Không vi phạm" không cần lý do', async () => {
    mo.reports.mockResolvedValue(
      page([
        group({
          targetType: 'comment',
          targetId: 'c1',
          target: { ...group().target, title: 'Mua giá rẻ tại spam.vn', url: null },
        }),
      ]),
    );
    mo.resolve.mockResolvedValue({ resolved: 1 });
    u.setStatus.mockResolvedValue(detail());
    renderAt(<AdminPage />, '/admin', '/admin?tab=moderation');
    await userEvent.click(await screen.findByRole('button', { name: 'Xử lý' }));
    let dialog = screen.getByRole('dialog', { name: 'Xử lý báo cáo' });
    await userEvent.click(
      within(dialog).getByRole('radio', { name: /Khóa tài khoản Kẻ chép tranh/ }),
    );
    await userEvent.type(within(dialog).getByLabelText(/^Lý do/), 'Spam nhiều lần');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() =>
      expect(u.setStatus).toHaveBeenCalledWith('u9', 'suspended', 'Spam nhiều lần'),
    );
    expect(mo.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ targetType: 'comment', resolution: 'user_suspended' }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Xử lý' }));
    dialog = screen.getByRole('dialog', { name: 'Xử lý báo cáo' });
    await userEvent.click(within(dialog).getByRole('radio', { name: /Không vi phạm/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() =>
      expect(mo.resolve).toHaveBeenLastCalledWith({
        targetType: 'comment',
        targetId: 'c1',
        resolution: 'no_action',
      }),
    );
  });
});

describe('Báo cáo vi phạm (người dùng)', () => {
  it('khách chưa đăng nhập: bấm báo cáo => sang trang đăng nhập', async () => {
    renderAt(
      <ReportButton targetType="artwork" targetId="w1" />,
      '/artworks/w1',
      '/artworks/w1',
      null,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Báo cáo vi phạm' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/login');
    expect(rp.create).not.toHaveBeenCalled();
  });

  it('chọn lý do bắt buộc, gửi xong cảm ơn; gửi trùng báo đang xem xét', async () => {
    rp.create.mockResolvedValueOnce({ id: 'r1', status: 'open', duplicate: false });
    rp.create.mockResolvedValueOnce({ id: 'r1', status: 'open', duplicate: true });
    renderAt(<ReportButton targetType="artwork" targetId="w1" />, '/artworks/w1', '/artworks/w1', {
      ...admin,
      role: 'collector',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Báo cáo vi phạm' }));
    const dialog = screen.getByRole('dialog', { name: 'Báo cáo tác phẩm' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gửi báo cáo' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Chọn lý do');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Vi phạm bản quyền' }));
    await userEvent.type(within(dialog).getByLabelText(/Mô tả thêm/), 'Chép từ trang của tôi');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Gửi báo cáo' }));
    expect(rp.create).toHaveBeenCalledWith({
      targetType: 'artwork',
      targetId: 'w1',
      reason: 'copyright',
      note: 'Chép từ trang của tôi',
    });
    expect(
      await screen.findByText(/Cảm ơn bạn! Đội ngũ Artium sẽ xem xét tác phẩm/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByText('Đóng', { selector: 'button' }));

    await userEvent.click(screen.getByRole('button', { name: 'Báo cáo vi phạm' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Spam / quảng cáo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    expect(await screen.findByText(/đã báo cáo tác phẩm này trước đó/)).toBeInTheDocument();
  });
});
