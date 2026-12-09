import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import { publicApi } from '../artworks/artworks-api';
import { conversationsApi } from '../social/conversations/conversations-api';
import { ArtistPage } from './ArtistPage';
import { sellersApi } from './sellers-api';

vi.mock('../artworks/artworks-api', () => ({
  publicApi: { list: vi.fn(), stats: vi.fn() },
}));
vi.mock('../social/conversations/conversations-api', () => ({
  conversationsApi: { open: vi.fn() },
}));
vi.mock('./sellers-api', () => ({
  PROFILE_TYPE_LABEL: {
    individual: 'Nghệ sĩ',
    gallery: 'Gallery',
    institution: 'Tổ chức nghệ thuật',
  },
  sellersApi: { get: vi.fn() },
}));
vi.mock('./ArtworkFeed', () => ({ ArtworkFeed: () => <div /> }));

const sellers = vi.mocked(sellersApi);
const artworks = vi.mocked(publicApi);
const chats = vi.mocked(conversationsApi);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

function renderArtist(userId: string | null = 'buyer-1') {
  const auth = { user: userId ? { id: userId } : null } as AuthContextValue;
  return render(
    <MemoryRouter initialEntries={['/artists/lan']}>
      <AuthContext.Provider value={auth}>
        <Routes>
          <Route path="/artists/:slug" element={<ArtistPage />} />
          <Route path="/login" element={<LocationProbe />} />
          <Route path="/messages/:id" element={<LocationProbe />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe('ArtistPage contact button', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sellers.get.mockResolvedValue({
      id: 'seller-profile-1',
      userId: 'artist-1',
      slug: 'lan',
      displayName: 'Nguyễn Lan',
      profileType: 'individual',
      bio: null,
      avatarUrl: null,
      coverImageUrl: null,
      location: null,
      socialLinks: {},
      verificationStatus: 'unverified',
      isFeatured: false,
      websites: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    artworks.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50, totalPages: 0 });
    artworks.stats.mockResolvedValue({
      artworkCount: 0,
      soldCount: 0,
      likeCount: 0,
      commentCount: 0,
    });
  });

  it('mở cuộc trò chuyện với nghệ sĩ rồi chuyển tới trang chat', async () => {
    const user = userEvent.setup();
    chats.open.mockResolvedValue({ id: 'conversation-1' } as never);
    renderArtist();

    await user.click(await screen.findByRole('button', { name: 'Nhắn tin' }));

    await waitFor(() => expect(chats.open).toHaveBeenCalledWith('artist-1'));
    expect(await screen.findByTestId('location')).toHaveTextContent('/messages/conversation-1');
  });

  it('ẩn nút với chính nghệ sĩ và chuyển người chưa đăng nhập tới đăng nhập', async () => {
    const user = userEvent.setup();
    const { unmount } = renderArtist('artist-1');
    expect(await screen.findByText('Nguyễn Lan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nhắn tin' })).not.toBeInTheDocument();
    unmount();

    renderArtist(null);
    await user.click(await screen.findByRole('button', { name: 'Nhắn tin' }));
    expect(await screen.findByTestId('location')).toHaveTextContent('/login');
    expect(chats.open).not.toHaveBeenCalled();
  });
});
