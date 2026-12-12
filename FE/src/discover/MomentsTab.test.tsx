import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { momentsApi } from '../social/social-api';
import type { Moment, Page } from '../social/types';
import { MomentsTab } from './MomentsTab';

const moment = (id: string, name: string): Moment => ({
  id,
  author: { id: `u-${id}`, fullName: name, avatarUrl: null, sellerSlug: null },
  caption: `Chú thích ${id}`,
  mediaType: 'image',
  mediaUrl: `https://img/${id}.jpg`,
  thumbnailUrl: `https://img/${id}-t.jpg`,
  durationSec: null,
  artworks: [],
  createdAt: new Date(Date.now() - 3600_000).toISOString(),
  expiresAt: new Date(Date.now() + 23 * 3600_000).toISOString(),
  expired: false,
  viewCount: 0,
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  canDelete: false,
});

const page = (items: Moment[]): Page<Moment> => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 24,
  totalPages: 1,
});

function setup(signedIn = true) {
  render(
    <MemoryRouter>
      <MomentsTab signedIn={signedIn} />
    </MemoryRouter>,
  );
}

describe('MomentsTab (Khám phá)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('hiện moment của mọi người kèm tên người đăng', async () => {
    const feed = vi
      .spyOn(momentsApi, 'feed')
      .mockResolvedValue(page([moment('a', 'Nguyễn Thị Lan'), moment('b', 'Trần Minh')]));
    setup();
    expect(await screen.findByText('Nguyễn Thị Lan')).toBeInTheDocument();
    expect(screen.getByText('Trần Minh')).toBeInTheDocument();
    expect(screen.getByText('Chú thích a')).toBeInTheDocument();
    expect(feed).toHaveBeenCalledWith('all', 1, expect.any(AbortSignal));
  });

  it('chuyển sang "Đang theo dõi" thì tải lại với scope following', async () => {
    const feed = vi
      .spyOn(momentsApi, 'feed')
      .mockImplementation((scope) =>
        Promise.resolve(page(scope === 'all' ? [moment('a', 'Nguyễn Thị Lan')] : [])),
      );
    setup();
    await screen.findByText('Nguyễn Thị Lan');
    fireEvent.click(screen.getByRole('tab', { name: 'Đang theo dõi' }));
    expect(
      await screen.findByText('Những người bạn theo dõi chưa có moment nào trong 24 giờ qua.'),
    ).toBeInTheDocument();
    expect(feed).toHaveBeenLastCalledWith('following', 1, expect.any(AbortSignal));
  });

  it('khách chưa đăng nhập: không có bộ lọc theo dõi', async () => {
    vi.spyOn(momentsApi, 'feed').mockResolvedValue(page([]));
    setup(false);
    expect(await screen.findByText('Chưa có moment nào trong 24 giờ qua.')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Đang theo dõi' })).not.toBeInTheDocument();
  });
});
