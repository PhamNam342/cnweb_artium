import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/auth-context';
import { ApiError } from '../../lib/api';
import { followsApi } from '../social-api';
import type { UserSummary } from '../types';
import { FollowButton } from './FollowButton';
import { FollowListDialog } from './FollowListDialog';

vi.mock('../social-api', () => ({
  followsApi: {
    follow: vi.fn(),
    unfollow: vi.fn(),
    stats: vi.fn(),
    followers: vi.fn(),
    following: vi.fn(),
  },
}));

const api = vi.mocked(followsApi);

function LoginProbe() {
  const loc = useLocation();
  return <div data-testid="login-url">{`${loc.pathname}${loc.search}`}</div>;
}

function renderWithAuth(
  ui: React.ReactNode,
  { userId, initialEntry = '/artworks/a1' }: { userId?: string | null; initialEntry?: string } = {},
) {
  const value = { user: userId ? { id: userId } : null } as unknown as AuthContextValue;
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider value={value}>
        <Routes>
          <Route path="/login" element={<LoginProbe />} />
          <Route path="*" element={ui} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const page = (items: UserSummary[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: 1,
});

describe('FollowButton', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('không hiện khi userId là chính mình', () => {
    renderWithAuth(<FollowButton userId="u1" initialFollowing={false} />, { userId: 'u1' });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('đổi trạng thái ngay khi bấm; gọi API lỗi thì trả lại như cũ', async () => {
    const user = userEvent.setup();
    let rejectCall!: (err: unknown) => void;
    api.follow.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectCall = reject;
        }),
    );

    renderWithAuth(<FollowButton userId="u2" initialFollowing={false} />, { userId: 'u1' });
    const btn = screen.getByRole('button', { name: 'Theo dõi' });
    await user.click(btn);

    // Đổi ngay (optimistic) và khóa nút khi đang gửi
    expect(btn).toHaveTextContent('Đang theo dõi');
    expect(btn).toBeDisabled();

    // Lỗi => trả lại trạng thái cũ
    rejectCall(new ApiError(500, 'Lỗi máy chủ'));
    await waitFor(() => expect(btn).toHaveTextContent('Theo dõi'));
    expect(btn).toBeEnabled();
  });

  it('chưa đăng nhập bấm vào thì chuyển tới /login?next=<trang hiện tại>', async () => {
    const user = userEvent.setup();
    renderWithAuth(<FollowButton userId="u2" initialFollowing={false} />, {
      userId: null,
      initialEntry: '/artworks/123?tab=info',
    });

    await user.click(screen.getByRole('button', { name: 'Theo dõi' }));
    expect(await screen.findByTestId('login-url')).toHaveTextContent(
      '/login?next=%2Fartworks%2F123%3Ftab%3Dinfo',
    );
    expect(api.follow).not.toHaveBeenCalled();
  });
});

describe('FollowListDialog', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('đổi tab gọi đúng API followers / following và nhấn Esc để đóng', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    api.followers.mockResolvedValue(
      page([
        {
          id: 'u2',
          fullName: 'Nguyễn Thị Lan',
          avatarUrl: null,
          sellerSlug: 'lan',
          isFollowing: false,
        },
      ]),
    );
    api.following.mockResolvedValue(
      page([
        {
          id: 'u3',
          fullName: 'Trần Đức Minh',
          avatarUrl: null,
          sellerSlug: 'minh',
          isFollowing: true,
        },
      ]),
    );

    renderWithAuth(<FollowListDialog userId="u1" initialTab="followers" onClose={onClose} />, {
      userId: 'u1',
    });

    expect(await screen.findByText('Nguyễn Thị Lan')).toBeInTheDocument();
    expect(api.followers).toHaveBeenCalledWith('u1', { page: 1, pageSize: 20 });
    expect(api.following).not.toHaveBeenCalled();

    await user.click(screen.getByRole('tab', { name: 'Đang theo dõi' }));
    expect(await screen.findByText('Trần Đức Minh')).toBeInTheDocument();
    expect(api.following).toHaveBeenCalledWith('u1', { page: 1, pageSize: 20 });

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hiện trạng thái rỗng theo từng tab', async () => {
    const user = userEvent.setup();
    api.followers.mockResolvedValue(page([]));
    api.following.mockResolvedValue(page([]));

    renderWithAuth(
      <FollowListDialog userId="u1" initialTab="followers" onClose={() => undefined} />,
      {
        userId: 'u1',
      },
    );

    expect(await screen.findByText('Chưa có ai theo dõi')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Đang theo dõi' }));
    expect(await screen.findByText('Chưa theo dõi ai')).toBeInTheDocument();
  });
});
