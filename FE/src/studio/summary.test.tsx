import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { ApiError } from '../lib/api';
import type { User } from '../lib/types';
import { SalesStatistics } from './SalesStatistics';
import type { SellerArtworkSummary, SellerSalesStats, SellerSocialStats } from './summary-api';
import { SummaryPage } from './SummaryPage';

const sm = vi.hoisted(() => ({
  sales: vi.fn(),
  artworks: vi.fn(),
  social: vi.fn(),
  publicSales: vi.fn(),
}));
const po = vi.hoisted(() => ({ summary: vi.fn() }));
vi.mock('./summary-api', () => ({ summaryApi: sm }));
vi.mock('../commerce/commerce-api', () => ({ payoutsApi: po }));

afterEach(() => vi.clearAllMocks());

const seller = { id: 's1', fullName: 'Lan Nguyễn', role: 'seller' } as User;
const day = (i: number) => `2026-12-${String(i + 1).padStart(2, '0')}`;

const sales: SellerSalesStats = {
  days: 7,
  revenue: 11_300_000,
  orderNet: 5_400_000,
  orders: 2,
  invoicesPaid: 1,
  itemsSold: 5,
  buyers: 2,
  toShip: 2,
  salesCount: 4,
  averagePrice: 2_750_000,
  medianPrice: 2_500_000,
  lastSales: [
    { artworkId: 'a1', title: 'Sen hồng', price: 1_000_000, soldAt: '2026-12-01T03:00:00Z' },
    { artworkId: 'a4', title: 'Tranh lụa', price: 5_000_000, soldAt: '2026-12-02T03:00:00Z' },
  ],
  daily: Array.from({ length: 7 }, (_, i) => ({
    date: day(i),
    revenue: i === 6 ? 11_300_000 : 0,
    sales: i === 6 ? 5 : 0,
  })),
  topArtworks: [{ artworkId: 'a4', title: 'Tranh lụa', sold: 1, revenue: 5_000_000 }],
};
const artworks: SellerArtworkSummary = {
  days: 7,
  counts: { total: 4, published: 2, soldOut: 1, drafts: 1, hidden: 0 },
  totalViews: 40,
  totalLikes: 3,
  totalComments: 2,
  viewsInPeriod: 12,
  daily: Array.from({ length: 7 }, (_, i) => ({ date: day(i), views: i })),
  topViewed: [
    {
      id: 'a1',
      title: 'Sen hồng',
      status: 'published',
      coverImageUrl: null,
      views: 9,
      likes: 1,
      comments: 0,
    },
  ],
};
const social: SellerSocialStats = {
  days: 7,
  followers: 30,
  newFollowers: 4,
  dailyFollowers: [],
  registrations: 6,
  upcomingEvents: [
    {
      id: 'e1',
      title: 'Triển lãm mùa đông',
      startsAt: '2026-12-20T10:00:00Z',
      registeredCount: 12,
      capacity: 50,
    },
  ],
};

function renderPage() {
  return render(
    <AuthContext.Provider
      value={{ user: seller, status: 'authenticated' } as unknown as AuthContextValue}
    >
      <MemoryRouter>
        <SummaryPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('SummaryPage', () => {
  it('hiện việc cần làm, chỉ số, biểu đồ, Sales Statistics, danh sách', async () => {
    sm.sales.mockResolvedValue(sales);
    sm.artworks.mockResolvedValue(artworks);
    sm.social.mockResolvedValue(social);
    po.summary.mockResolvedValue({ available: { amount: 900_000, items: [] } });
    renderPage();

    expect(await screen.findByText('2 đơn chờ gửi hàng')).toBeInTheDocument();
    expect(screen.getByText('1 tác phẩm nháp chưa đăng')).toBeInTheDocument();
    expect(await screen.findByText('Có tiền rút được')).toBeInTheDocument();
    const tiles = screen.getByRole('region', { name: 'Chỉ số chính' });
    expect(within(tiles).getByText('11,3tr ₫')).toBeInTheDocument();
    expect(within(tiles).getByText('12')).toBeInTheDocument();
    expect(within(tiles).getByText('4')).toBeInTheDocument();
    expect(screen.getByText('Thống kê bán hàng của Lan Nguyễn')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Triển lãm mùa đông/ })).toHaveAttribute(
      'href',
      '/events/e1',
    );
    expect(screen.getByText('30 người theo dõi')).toBeInTheDocument();
    expect(sm.sales).toHaveBeenCalledWith(30, expect.anything());

    await userEvent.click(screen.getByRole('tab', { name: '7 ngày' }));
    await waitFor(() => expect(sm.sales).toHaveBeenCalledWith(7, expect.anything()));
    expect(sm.artworks).toHaveBeenCalledWith(7, expect.anything());
  });

  it('một service lỗi chỉ khối đó báo lỗi; chưa bán gì thì không có Sales Statistics', async () => {
    sm.sales.mockResolvedValue({ ...sales, salesCount: 0, lastSales: [], toShip: 0 });
    sm.artworks.mockRejectedValue(new ApiError(503, 'Dịch vụ kho đang bận'));
    sm.social.mockResolvedValue({ ...social, upcomingEvents: [] });
    po.summary.mockResolvedValue({ available: { amount: 0, items: [] } });
    renderPage();

    expect((await screen.findAllByText('Dịch vụ kho đang bận')).length).toBeGreaterThan(0);
    expect(await screen.findByText(/Khi bạn bán tác phẩm đầu tiên/)).toBeInTheDocument();
    expect(screen.queryByText(/Thống kê bán hàng của/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tạo sự kiện' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Việc cần làm' })).not.toBeInTheDocument();
  });
});

describe('SalesStatistics', () => {
  it('giá trung bình / trung vị + chấm 5 lần bán, có bảng cho trình đọc màn hình', async () => {
    render(<SalesStatistics name="Lan" stats={sales} />);
    expect(screen.getByText(/2\.750\.000/)).toBeInTheDocument();
    expect(screen.getByText(/2\.500\.000/)).toBeInTheDocument();
    const dot = screen.getByLabelText(/Tranh lụa: 5\.000\.000/);
    await userEvent.hover(dot);
    expect(screen.getByText(/Tranh lụa · /)).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('không có lần bán nào thì không hiện', () => {
    const { container } = render(
      <SalesStatistics name="Lan" stats={{ ...sales, salesCount: 0, lastSales: [] }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
