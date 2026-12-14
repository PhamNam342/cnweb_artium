import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import type { PublicArtwork, Tag } from '../artworks/types';
import type { User } from '../lib/types';
import { ArtistPage } from './ArtistPage';
import { DiscoverPage } from './DiscoverPage';
import { artworkQuery } from './filters';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  artworkStats: vi.fn(),
  tags: vi.fn(),
  sellers: vi.fn(),
  seller: vi.fn(),
  status: vi.fn(),
  followStats: vi.fn(),
  follow: vi.fn(),
  unfollow: vi.fn(),
  followers: vi.fn(),
  following: vi.fn(),
  events: vi.fn(),
}));

vi.mock('../artworks/artworks-api', () => ({
  publicApi: { list: mocks.list, stats: mocks.artworkStats, systemTags: mocks.tags },
}));
vi.mock('../social/social-api', () => ({
  reactionsApi: { status: mocks.status, like: vi.fn(), unlike: vi.fn() },
  followsApi: {
    stats: mocks.followStats,
    follow: mocks.follow,
    unfollow: mocks.unfollow,
    followers: mocks.followers,
    following: mocks.following,
  },
}));
vi.mock('../events/events-api', () => ({ eventsApi: { list: mocks.events } }));
vi.mock('./sellers-api', async (orig) => ({
  ...(await orig<typeof import('./sellers-api')>()),
  sellersApi: { list: mocks.sellers, get: mocks.seller },
}));

beforeAll(() => {
  // jsdom không có IntersectionObserver
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => vi.clearAllMocks());

const TAGS: Tag[] = [
  { id: 't1', name: 'Sơn mài', slug: 'son-mai', category: 'medium', isSystem: true },
  { id: 't2', name: 'Đương đại', slug: 'duong-dai', category: 'style', isSystem: true },
];

const art = (id: string, over: Partial<PublicArtwork> = {}) =>
  ({
    id,
    title: `Tranh ${id}`,
    status: 'published',
    listingType: 'for_sale',
    price: 25_000_000,
    coverImage: null,
    likeCount: 7,
    seller: {
      sellerId: 's1',
      slug: 'lan',
      displayName: 'Nguyễn Thị Lan',
      avatarUrl: null,
      isVerified: true,
    },
    ...over,
  }) as PublicArtwork;

const page = <T,>(items: T[], total = items.length) => ({
  items,
  total,
  page: 1,
  pageSize: 20,
  totalPages: 1,
});

function Where() {
  const loc = useLocation();
  return <p data-testid="url">{loc.search}</p>;
}

function renderAt(url: string) {
  mocks.tags.mockResolvedValue(TAGS);
  return render(
    <AuthContext.Provider
      value={{ user: { id: 'u1', city: 'Hà Nội' } as User } as unknown as AuthContextValue}
    >
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/home"
            element={
              <>
                <DiscoverPage />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('artworkQuery', () => {
  it('đọc URL thành tham số API: khoảng giá, nhiều tag, sắp xếp mặc định theo tab', () => {
    const p = new URLSearchParams('price=5-20&medium=son-mai,lua&style=duong-dai&size=large');
    expect(artworkQuery(p, 'artworks')).toMatchObject({
      sort: 'newest',
      minPrice: 5_000_000,
      maxPrice: 20_000_000,
      tags: ['son-mai', 'lua', 'duong-dai'],
      size: 'large',
    });
    expect(artworkQuery(new URLSearchParams(), 'top').sort).toBe('popular');
  });
});

describe('DiscoverPage', () => {
  it('mặc định tab Nổi bật: lưới tác phẩm phổ biến, thẻ có giá + nghệ sĩ + nhãn nổi bật', async () => {
    mocks.list.mockResolvedValue(page([art('a1')]));
    mocks.status.mockResolvedValue({ a1: { liked: true, count: 12 } });
    renderAt('/home');
    expect(screen.getByRole('tab', { name: 'Nổi bật' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('link', { name: 'Tranh a1' })).toBeInTheDocument();
    expect(screen.getByText('25.000.000 ₫')).toBeInTheDocument();
    expect(screen.getByText('🔥 Nổi bật')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Thị Lan')).toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'popular', page: 1 }),
      expect.anything(),
    );
    // số tym lấy bằng 1 request cho cả trang
    expect(await screen.findByRole('button', { name: 'Bỏ thích (12)' })).toBeInTheDocument();
    expect(mocks.status).toHaveBeenCalledTimes(1);
    expect(mocks.status).toHaveBeenCalledWith('artwork', ['a1']);
    expect(screen.getByRole('button', { name: 'Xem bình luận (0)' })).toBeInTheDocument();
  });

  it('bộ lọc: chọn chip cập nhật URL + số bộ lọc; "Xóa tất cả" tắt khi chưa chọn', async () => {
    const user = userEvent.setup();
    mocks.list.mockResolvedValue(page([art('a1')]));
    renderAt('/home?tab=artworks');
    await screen.findByRole('link', { name: 'Tranh a1' });

    await user.click(screen.getByRole('button', { name: /Bộ lọc/ }));
    const panel = screen.getByRole('dialog', { name: 'Bộ lọc' });
    expect(within(panel).getByRole('button', { name: 'Xóa tất cả' })).toBeDisabled();

    await user.click(within(panel).getByRole('button', { name: 'Sơn mài' }));
    await user.click(within(panel).getByRole('button', { name: 'Đương đại' }));
    await user.click(within(panel).getByRole('button', { name: '5 – 20 triệu' }));
    expect(screen.getByTestId('url')).toHaveTextContent(
      '?tab=artworks&medium=son-mai&style=duong-dai&price=5-20',
    );
    expect(within(panel).getByText('3 bộ lọc đang áp dụng')).toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ tags: ['son-mai', 'duong-dai'], minPrice: 5_000_000 }),
        expect.anything(),
      ),
    );

    await user.click(within(panel).getByRole('button', { name: 'Xóa tất cả' }));
    expect(screen.getByTestId('url')).toHaveTextContent('?tab=artworks');
  });

  it('tìm kiếm theo tab, đổi tab thì bỏ tìm kiếm / bộ lọc', async () => {
    const user = userEvent.setup();
    mocks.list.mockResolvedValue(page([]));
    renderAt('/home?tab=artworks');
    await user.type(screen.getByRole('searchbox'), 'phố cổ{Enter}');
    expect(screen.getByTestId('url')).toHaveTextContent('q=ph');
    expect(await screen.findByText(/Không có tác phẩm nào khớp/)).toBeInTheDocument();

    mocks.sellers.mockResolvedValue(page([]));
    await user.click(screen.getByRole('tab', { name: 'Nghệ sĩ' }));
    expect(screen.getByTestId('url')).toHaveTextContent('?tab=profiles');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveAttribute('placeholder', 'Tìm nghệ sĩ, gallery');
  });

  it('tab Nghệ sĩ: thẻ nghệ sĩ kèm số tác phẩm và link xem tác phẩm', async () => {
    mocks.sellers.mockResolvedValue(
      page([
        {
          id: 'p1',
          userId: 'u9',
          slug: 'hanoi-art',
          displayName: 'Hanoi Art Space',
          profileType: 'gallery',
          avatarUrl: null,
          location: 'Hà Nội',
          isVerified: true,
          isFeatured: true,
        },
      ]),
    );
    mocks.list.mockResolvedValue(page([art('a1'), art('a2')], 8));
    mocks.tags.mockResolvedValue(TAGS);
    renderAt('/home?tab=profiles&ptype=gallery');
    expect(await screen.findByRole('link', { name: 'Hanoi Art Space' })).toBeInTheDocument();
    expect(mocks.sellers).toHaveBeenCalledWith(
      expect.objectContaining({ profileType: 'gallery', page: 1 }),
      expect.anything(),
    );
    expect(await screen.findByText('8 tác phẩm')).toBeInTheDocument();
    expect(screen.getByText('Gallery')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Xem hồ sơ/ })).toHaveAttribute(
      'href',
      '/artists/hanoi-art',
    );
    expect(screen.getByRole('link', { name: 'Hanoi Art Space' })).toHaveAttribute(
      'href',
      '/artists/hanoi-art',
    );
    expect(screen.getByText('+ Xem thêm')).toBeInTheDocument();
  });

  it('tab Sự kiện: ẩn tìm kiếm / bộ lọc, liệt kê sự kiện sắp diễn ra', async () => {
    mocks.events.mockResolvedValue({
      items: [
        {
          id: 'e1',
          title: 'Workshop sơn mài',
          type: 'workshop',
          status: 'published',
          phase: 'upcoming',
          startsAt: '2030-01-05T02:00:00.000Z',
          endsAt: '2030-01-05T04:00:00.000Z',
          timezone: 'Asia/Ho_Chi_Minh',
          location: { mode: 'offline', venue: 'Xưởng Lan', address: 'Hà Nội' },
          coverImageUrl: null,
          capacity: 10,
          seatsLeft: 4,
          registeredCount: 6,
          visibility: 'public',
          waitlistCount: 0,
          registrationOpen: true,
          registrationDeadline: null,
          organizer: { id: 'u1', fullName: 'Nguyễn Thị Lan', avatarUrl: null, sellerSlug: 'lan' },
        },
      ],
      total: 1,
      page: 1,
      pageSize: 8,
    });
    renderAt('/home?tab=events');
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Bộ lọc/ })).not.toBeInTheDocument();
    expect(await screen.findByText('Workshop sơn mài')).toBeInTheDocument();
    expect(mocks.events).toHaveBeenCalledWith(
      expect.objectContaining({ when: 'upcoming', page: 1 }),
      expect.anything(),
    );
    expect(screen.getByRole('link', { name: 'Xem tất cả sự kiện' })).toHaveAttribute(
      'href',
      '/events',
    );
  });

  it('tab Sự kiện: chưa có sự kiện nào', async () => {
    mocks.events.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 8 });
    renderAt('/home?tab=events');
    expect(await screen.findByText('Chưa có sự kiện sắp diễn ra.')).toBeInTheDocument();
  });
});

describe('ArtistPage', () => {
  const profile = {
    id: 's1',
    userId: 'u9',
    slug: 'lan',
    displayName: 'Nguyễn Thị Lan',
    profileType: 'individual',
    bio: 'Họa sĩ sơn mài\nTriển lãm 2026',
    avatarUrl: null,
    coverImageUrl: null,
    location: 'Hà Nội',
    socialLinks: { instagram: 'https://instagram.com/lan' },
    verificationStatus: 'verified',
    isFeatured: true,
    websites: [],
    createdAt: '2026-01-02T00:00:00Z',
  };

  function renderArtist(userId = 'u1') {
    mocks.list.mockResolvedValue(page([art('a1', { likeCount: 3 }), art('a2', { likeCount: 2 })]));
    mocks.artworkStats.mockResolvedValue({
      artworkCount: 62,
      soldCount: 14,
      likeCount: 320,
      commentCount: 45,
    });
    mocks.followStats.mockResolvedValue({
      followerCount: 12,
      followingCount: 3,
      isFollowing: false,
    });
    mocks.status.mockResolvedValue({});
    return render(
      <AuthContext.Provider value={{ user: { id: userId } as User } as unknown as AuthContextValue}>
        <MemoryRouter initialEntries={['/artists/lan']}>
          <Routes>
            <Route path="/artists/:slug" element={<ArtistPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
  }

  it('hiển thị hồ sơ, số liệu từ API stats + FollowStats và cập nhật ngay khi theo dõi', async () => {
    const user = userEvent.setup();
    mocks.seller.mockResolvedValue(profile);
    mocks.follow.mockResolvedValue({ following: true, followerCount: 13 });
    renderArtist();
    expect(await screen.findByRole('heading', { name: /Nguyễn Thị Lan/ })).toBeInTheDocument();
    expect(screen.getByText('@lan')).toBeInTheDocument();
    expect(
      within(screen.getByRole('heading', { name: /Nguyễn Thị Lan/ })).getByLabelText('đã xác minh'),
    ).toBeInTheDocument();
    expect(mocks.seller).toHaveBeenCalledWith('lan', expect.anything());
    expect(mocks.artworkStats).toHaveBeenCalledWith('lan', expect.anything());
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ sellerSlug: 'lan' }),
      expect.anything(),
    );
    expect(await screen.findByText('Tranh a1')).toBeInTheDocument();

    // Dòng phụ dưới tên: đã bán · lượt tym
    expect(screen.getByText('14 đã bán · 320 lượt tym')).toBeInTheDocument();

    // Khối 3 số liệu bên phải: tác phẩm | người theo dõi | đang theo dõi
    const stats = screen.getByText('người theo dõi').closest('dl') as HTMLElement;
    await waitFor(() => expect(within(stats).getByText('62')).toBeInTheDocument());
    expect(within(stats).getByRole('button', { name: '12 người theo dõi' })).toBeInTheDocument();
    expect(within(stats).getByRole('button', { name: '3 đang theo dõi' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Sửa hồ sơ/ })).not.toBeInTheDocument();

    // Bấm Theo dõi => số người theo dõi tăng ngay
    await user.click(screen.getByRole('button', { name: 'Theo dõi' }));
    expect(mocks.follow).toHaveBeenCalledWith('u9');
    expect(
      await within(stats).findByRole('button', { name: '13 người theo dõi' }),
    ).toBeInTheDocument();
  });

  it('tab Giới thiệu hiện bio, liên kết; chủ hồ sơ thấy nút sửa và không thấy nút Theo dõi', async () => {
    mocks.seller.mockResolvedValue(profile);
    renderArtist('u9');
    await screen.findByRole('heading', { name: /Nguyễn Thị Lan/ });
    expect(screen.getByRole('link', { name: /Sửa hồ sơ/ })).toHaveAttribute('href', '/profile');
    expect(screen.queryByRole('button', { name: 'Theo dõi' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Giới thiệu' }));
    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute(
      'href',
      'https://instagram.com/lan',
    );
  });

  it('slug không tồn tại thì báo lỗi', async () => {
    const { ApiError } = await import('../lib/api');
    mocks.seller.mockRejectedValue(new ApiError(404, 'Không tìm thấy hồ sơ'));
    renderArtist();
    expect(await screen.findByText('Không tìm thấy hồ sơ')).toBeInTheDocument();
  });
});
