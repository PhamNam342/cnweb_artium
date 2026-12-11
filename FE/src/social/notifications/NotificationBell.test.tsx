import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/auth-context';
import { notificationsApi } from '../social-api';
import type { NotificationItem } from '../types';
import { NotificationBell } from './NotificationBell';
import { resolveNotificationPath } from './notification-route';

vi.mock('../social-api', () => ({
  notificationsApi: {
    list: vi.fn(),
    unreadCount: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  },
}));

const api = vi.mocked(notificationsApi);

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname}</div>;
}

function renderBell(userId: string | null = 'u1') {
  const value = { user: userId ? { id: userId } : null } as unknown as AuthContextValue;
  return render(
    <MemoryRouter initialEntries={['/home']}>
      <AuthContext.Provider value={value}>
        <NotificationBell />
        <Routes>
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const makeNotif = (over: Partial<NotificationItem> = {}): NotificationItem => ({
  id: 'n1',
  type: 'social.reaction.created',
  targetType: 'artwork',
  targetId: 'art-1',
  title: 'Nguyễn Thị Lan đã thích tác phẩm của bạn',
  body: 'Phố cổ mùa thu',
  data: { artworkId: 'art-1' },
  actor: {
    id: 'u2',
    fullName: 'Nguyễn Thị Lan',
    avatarUrl: null,
    sellerSlug: 'nguyen-thi-lan',
  },
  readAt: null,
  createdAt: new Date(Date.now() - 2 * 60_000).toISOString(),
  ...over,
});

describe('NotificationBell', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('ẩn badge khi 0, hiện số khi 1..9 và "9+" khi > 9', async () => {
    api.unreadCount.mockResolvedValueOnce({ count: 0 });
    const { unmount } = renderBell();
    await waitFor(() => expect(api.unreadCount).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    unmount();

    api.unreadCount.mockResolvedValueOnce({ count: 12 });
    renderBell();
    expect(await screen.findByText('9+')).toBeInTheDocument();
  });

  it('poll unread-count mỗi 30 giây và khi tab được focus lại', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.unreadCount.mockResolvedValue({ count: 2 });

    renderBell();
    await waitFor(() => expect(api.unreadCount).toHaveBeenCalledTimes(1));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(api.unreadCount).toHaveBeenCalledTimes(2);

    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(api.unreadCount).toHaveBeenCalledTimes(3));
  });

  it('bấm chuông khi rỗng hiện "Chưa có thông báo nào" và bấm Esc để đóng', async () => {
    const user = userEvent.setup();
    api.unreadCount.mockResolvedValue({ count: 0 });
    api.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });

    renderBell();
    await user.click(screen.getByRole('button', { name: 'Thông báo' }));
    expect(await screen.findByText('Chưa có thông báo nào')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Thông báo' })).not.toBeInTheDocument();
  });

  it('bấm một thông báo chưa đọc => giảm badge ngay, gọi markRead và điều hướng đúng đích', async () => {
    const user = userEvent.setup();
    api.unreadCount.mockResolvedValue({ count: 1 });
    api.list.mockResolvedValue({
      items: [makeNotif()],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    api.markRead.mockResolvedValue({
      id: 'n1',
      readAt: new Date().toISOString(),
      unreadCount: 0,
    });

    renderBell();
    expect(await screen.findByText('1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Thông báo/ }));
    expect(await screen.findByText('Phố cổ mùa thu')).toBeInTheDocument();
    expect(screen.getByLabelText('Chưa đọc')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Nguyễn Thị Lan đã thích tác phẩm/ }));

    expect(api.markRead).toHaveBeenCalledWith('n1');
    expect(screen.getByTestId('loc')).toHaveTextContent('/artworks/art-1');
    await waitFor(() => expect(screen.queryByText('1')).not.toBeInTheDocument());
  });

  it('nút "Đánh dấu tất cả đã đọc" đưa badge về 0', async () => {
    const user = userEvent.setup();
    api.unreadCount.mockResolvedValue({ count: 2 });
    api.list.mockResolvedValue({
      items: [makeNotif({ id: 'n1' }), makeNotif({ id: 'n2' })],
      total: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    api.markAllRead.mockResolvedValue({ updatedCount: 2, unreadCount: 0 });

    renderBell();
    expect(await screen.findByText('2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Thông báo/ }));
    await screen.findAllByLabelText('Chưa đọc');

    await user.click(screen.getByRole('button', { name: 'Đánh dấu tất cả đã đọc' }));
    await waitFor(() => expect(api.markAllRead).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText('Chưa đọc')).not.toBeInTheDocument();
    expect(screen.queryByText('2')).not.toBeInTheDocument();
  });
});

describe('resolveNotificationPath', () => {
  it('điều hướng đúng cho tác phẩm, follow, đơn hàng, moment', () => {
    expect(resolveNotificationPath(makeNotif())).toBe('/artworks/art-1');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'social.followed',
          targetType: 'user',
          targetId: 'u1',
          data: {},
          actor: { id: 'u2', fullName: 'Lan', avatarUrl: null, sellerSlug: 'nguyen-thi-lan' },
        }),
      ),
    ).toBe('/artists/nguyen-thi-lan');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'social.followed',
          targetType: 'user',
          targetId: 'u1',
          data: {},
          actor: { id: 'u3', fullName: 'Anh', avatarUrl: null, sellerSlug: null },
        }),
      ),
    ).toBe('/profile');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'order.paid',
          targetType: 'order',
          targetId: 'o1',
          data: { orderId: 'o1' },
        }),
      ),
    ).toBe('/studio/orders');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'seller_order.shipped',
          targetType: 'seller_order',
          targetId: 'so1',
          data: { orderId: 'o1' },
        }),
      ),
    ).toBe('/orders/o1');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'social.reaction.created',
          targetType: 'moment',
          targetId: 'm1',
          data: { momentId: 'm1' },
        }),
      ),
    ).toBe('/moments');
  });

  it('kiểm duyệt: báo cáo đã xử lý về trang chủ, nội dung bị ẩn về nơi sửa', () => {
    expect(
      resolveNotificationPath(
        makeNotif({ type: 'report.resolved', targetType: 'artwork', targetId: 'w1', data: {} }),
      ),
    ).toBe('/home');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'moderation.content_hidden',
          targetType: 'artwork',
          targetId: 'w1',
          data: {},
        }),
      ),
    ).toBe('/studio/artworks/w1/edit');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'moderation.content_hidden',
          targetType: 'event',
          targetId: 'e1',
          data: {},
        }),
      ),
    ).toBe('/events/e1');
    expect(
      resolveNotificationPath(
        makeNotif({
          type: 'moderation.content_hidden',
          targetType: 'comment',
          targetId: 'c1',
          data: { targetType: 'artwork', targetId: 'w2' },
        }),
      ),
    ).toBe('/artworks/w2');
  });
});
