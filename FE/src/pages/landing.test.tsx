import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { LandingPage } from './LandingPage';

const m = vi.hoisted(() => ({ api: vi.fn(), artworks: vi.fn(), sellers: vi.fn() }));
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  api: m.api,
}));
vi.mock('../artworks/artworks-api', () => ({ publicApi: { list: m.artworks } }));
vi.mock('../discover/sellers-api', async (orig) => ({
  ...(await orig<typeof import('../discover/sellers-api')>()),
  sellersApi: { list: m.sellers },
}));

afterEach(() => vi.clearAllMocks());

function renderLanding(status: 'guest' | 'authenticated' = 'guest') {
  return render(
    <AuthContext.Provider value={{ status, user: null } as unknown as AuthContextValue}>
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('LandingPage', () => {
  it('số liệu thật (ẩn ô bằng 0), tác phẩm và nghệ sĩ từ API, chuyển tab công cụ', async () => {
    m.api.mockResolvedValue({
      artworkCount: 120,
      soldCount: 0,
      artistCount: 8,
      averagePrice: 4_500_000,
    });
    m.artworks.mockResolvedValue({
      items: [
        {
          id: 'a1',
          title: 'Sen',
          coverImage: { url: 'https://img/1.jpg' },
          seller: { displayName: 'Lan' },
        },
      ],
    });
    m.sellers.mockResolvedValue({
      items: [
        {
          id: 's1',
          userId: 'u1',
          slug: 'lan',
          displayName: 'Nguyễn Thị Lan',
          profileType: 'individual',
          avatarUrl: null,
          location: 'Hà Nội',
          isVerified: true,
          isFeatured: false,
        },
      ],
    });
    renderLanding();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sáng tác nhiều hơn');
    const strip = screen.getByLabelText('Tác phẩm và số liệu Artium');
    // Dải chạy ngang có 2 bản nối đuôi: bản thứ 2 ẩn với trình đọc màn hình và không nhận focus
    const copies = strip.querySelectorAll('.lp-marquee__set');
    expect(copies).toHaveLength(2);
    expect(copies[1]).toHaveAttribute('aria-hidden', 'true');
    expect(copies[1]).toHaveAttribute('inert');
    await within(strip).findAllByText('120');
    within(copies[0] as HTMLElement).getByText('120');
    expect(within(copies[0] as HTMLElement).getByText('4,5 tr ₫')).toBeInTheDocument();
    expect(within(strip).queryByText('Tác phẩm đã bán')).not.toBeInTheDocument();
    expect(within(strip).getAllByRole('link', { name: /Sen/ })[0]).toHaveAttribute(
      'href',
      '/artworks/a1',
    );
    expect(await screen.findByRole('link', { name: /Nguyễn Thị Lan/ })).toHaveAttribute(
      'href',
      '/artists/lan',
    );

    expect(screen.getByRole('tab', { name: 'Trang portfolio' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    screen.getByRole('tab', { name: 'Email marketing' }).click();
    expect(await screen.findByText(/Gửi bản tin tới danh bạ khách/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: 'Đăng nhập' }),
    ).toHaveAttribute('href', '/login');
  });

  it('đã đăng nhập: nút dẫn vào ứng dụng; API lỗi vẫn hiện trang', async () => {
    m.api.mockRejectedValue(new Error('x'));
    m.artworks.mockRejectedValue(new Error('x'));
    m.sellers.mockRejectedValue(new Error('x'));
    renderLanding('authenticated');
    expect(screen.getAllByRole('link', { name: 'Vào Artium' })[0]).toHaveAttribute('href', '/home');
    expect(
      within(screen.getByRole('banner')).queryByRole('link', { name: 'Đăng nhập' }),
    ).not.toBeInTheDocument();
  });
});
