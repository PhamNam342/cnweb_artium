import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api';
import { PublicSitePage } from './PublicSitePage';
import type { MySite, PublicSite } from './site-api';
import { SiteEditorPage } from './SiteEditorPage';

const sa = vi.hoisted(() => ({ mine: vi.fn(), save: vi.fn(), get: vi.fn(), subscribe: vi.fn() }));
const aw = vi.hoisted(() => ({ listMine: vi.fn() }));
const pub = vi.hoisted(() => ({ list: vi.fn() }));
const sel = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('./site-api', async (orig) => ({
  ...(await orig<typeof import('./site-api')>()),
  siteApi: sa,
}));
vi.mock('../artworks/artworks-api', () => ({ artworksApi: aw, publicApi: pub }));
vi.mock('../discover/sellers-api', async (orig) => ({
  ...(await orig<typeof import('../discover/sellers-api')>()),
  sellersApi: sel,
}));

afterEach(() => vi.clearAllMocks());

const mySite: MySite = {
  slug: 'nguyen-thi-lan',
  subscribers: 3,
  isPublished: false,
  template: 'classic',
  accentColor: '#0f6bff',
  headline: null,
  about: null,
  heroArtworkId: null,
  featuredArtworkIds: [],
  showPrices: true,
  newsletterEnabled: true,
  newsletterTitle: null,
  contactEmail: null,
  publishedAt: null,
  updatedAt: null,
};
const art = (id: string, title: string, status = 'published') => ({
  id,
  title,
  status,
  price: 1_000_000,
  coverImage: null,
});

describe('SiteEditorPage', () => {
  it('chọn mẫu, màu, tác phẩm nổi bật theo thứ tự rồi lưu & xuất bản', async () => {
    sa.mine.mockResolvedValue(mySite);
    aw.listMine.mockResolvedValue({
      items: [art('a1', 'Sen'), art('a2', 'Phố', 'sold_out'), art('a3', 'Nháp', 'draft')],
    });
    sa.save.mockImplementation((body: object) =>
      Promise.resolve({ ...mySite, ...body, subscribers: 3 }),
    );
    render(
      <MemoryRouter>
        <SiteEditorPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Chưa xuất bản')).toBeInTheDocument();
    expect(screen.getByText(/3 người đăng ký/)).toBeInTheDocument();
    // Bản nháp không chọn được (không công khai).
    expect(screen.queryByRole('button', { name: 'Chọn Nháp' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByLabelText(/Tối/));
    await userEvent.click(screen.getByRole('button', { name: 'Màu #e4572e' }));
    await userEvent.type(screen.getByLabelText('Dòng giới thiệu ngắn'), 'Sơn mài');
    await userEvent.click(screen.getByRole('button', { name: 'Chọn Phố' }));
    await userEvent.click(screen.getByRole('button', { name: 'Chọn Sen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Lưu & xuất bản' }));

    await waitFor(() =>
      expect(sa.save).toHaveBeenCalledWith(
        expect.objectContaining({
          isPublished: true,
          template: 'dark',
          accentColor: '#e4572e',
          headline: 'Sơn mài',
          featuredArtworkIds: ['a2', 'a1'],
        }),
      ),
    );
    expect(await screen.findByText('Đang xuất bản')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Xem trang/ })).toHaveAttribute(
      'href',
      '/site/nguyen-thi-lan',
    );
  });

  it('lỗi khi lưu thì báo, không mất dữ liệu đang sửa', async () => {
    sa.mine.mockResolvedValue(mySite);
    aw.listMine.mockResolvedValue({ items: [] });
    sa.save.mockRejectedValue(new ApiError(400, 'Màu nhấn phải dạng #rrggbb'));
    render(
      <MemoryRouter>
        <SiteEditorPage />
      </MemoryRouter>,
    );
    await userEvent.type(await screen.findByLabelText('Dòng giới thiệu ngắn'), 'Xin chào');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Màu nhấn phải dạng #rrggbb');
    expect(screen.getByLabelText('Dòng giới thiệu ngắn')).toHaveValue('Xin chào');
  });
});

const publicSite: PublicSite = {
  slug: 'nguyen-thi-lan',
  sellerId: 's1',
  name: 'Nguyễn Thị Lan',
  template: 'gallery',
  accentColor: '#e4572e',
  headline: 'Tranh sơn mài',
  about: null,
  hero: null,
  featured: [
    {
      id: 'a1',
      title: 'Sen',
      coverImageUrl: 'https://img/1.jpg',
      price: 2_000_000,
      status: 'published',
    },
  ],
  showPrices: true,
  newsletter: { enabled: true, title: null },
  contactEmail: 'lan@studio.vn',
};

function renderPublic() {
  return render(
    <MemoryRouter initialEntries={['/site/nguyen-thi-lan']}>
      <Routes>
        <Route path="/site/:slug" element={<PublicSitePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PublicSitePage', () => {
  it('hiện tác phẩm nổi bật + tác phẩm khác (không lặp), giới thiệu từ hồ sơ, đăng ký bản tin', async () => {
    sa.get.mockResolvedValue(publicSite);
    sel.get.mockResolvedValue({
      profileType: 'artist',
      location: 'Hà Nội',
      bio: 'Họa sĩ sơn mài',
      avatarUrl: null,
      socialLinks: { instagram: 'https://instagram.com/lan' },
      websites: [],
    });
    pub.list.mockResolvedValue({
      items: [
        { id: 'a1', title: 'Sen', price: 2_000_000, status: 'published', coverImage: null },
        { id: 'a2', title: 'Phố', price: 3_000_000, status: 'sold_out', coverImage: null },
      ],
    });
    sa.subscribe.mockResolvedValue({ ok: true });
    const { container } = renderPublic();

    expect(await screen.findByRole('heading', { name: 'Nguyễn Thị Lan' })).toBeInTheDocument();
    expect(container.querySelector('.psite')).toHaveAttribute('data-template', 'gallery');
    const featured = screen.getByRole('heading', { name: 'Tác phẩm nổi bật' }).parentElement!;
    expect(within(featured).getByText('2.000.000 ₫')).toBeInTheDocument();
    const others = (await screen.findByRole('heading', { name: 'Tác phẩm khác' })).parentElement!;
    expect(within(others).queryByText('Sen')).not.toBeInTheDocument();
    expect(within(others).getByText('Đã bán')).toBeInTheDocument();
    expect(await screen.findByText('Họa sĩ sơn mài')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute(
      'href',
      'https://instagram.com/lan',
    );

    await userEvent.type(screen.getByLabelText('Email'), ' fan@mail.vn ');
    await userEvent.click(screen.getByRole('button', { name: 'Đăng ký' }));
    expect(sa.subscribe).toHaveBeenCalledWith('nguyen-thi-lan', {
      email: 'fan@mail.vn',
      fullName: undefined,
      website: undefined,
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Cảm ơn bạn');
  });

  it('trang chưa xuất bản => báo không tồn tại', async () => {
    sa.get.mockRejectedValue(new ApiError(404, 'Trang portfolio không tồn tại hoặc chưa xuất bản'));
    sel.get.mockRejectedValue(new ApiError(404, 'x'));
    pub.list.mockResolvedValue({ items: [] });
    renderPublic();
    expect(
      await screen.findByText('Trang portfolio không tồn tại hoặc chưa xuất bản'),
    ).toBeInTheDocument();
  });
});
