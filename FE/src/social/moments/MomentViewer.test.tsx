import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Moment } from '../types';
import { MomentViewer } from './MomentViewer';

const moment = (id: string, over: Partial<Moment> = {}): Moment => ({
  id,
  author: { id: 'u1', fullName: 'Nguyễn Thị Lan', avatarUrl: null, sellerSlug: 'lan' },
  caption: `Chú thích ${id}`,
  mediaType: 'image',
  mediaUrl: `https://img/${id}.jpg`,
  thumbnailUrl: `https://img/${id}-t.jpg`,
  durationSec: null,
  artworks: [],
  createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  expiresAt: new Date(Date.now() + 22 * 3600_000).toISOString(),
  expired: false,
  viewCount: 7,
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  canDelete: true,
  ...over,
});

function setup(list: Moment[], start = 0) {
  const onClose = vi.fn();
  const onDelete = vi.fn();
  render(
    <MemoryRouter>
      <MomentViewer moments={list} startIndex={start} onClose={onClose} onDelete={onDelete} />
    </MemoryRouter>,
  );
  return { onClose, onDelete };
}

describe('MomentViewer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('mở đúng moment được chọn, hiện tác giả, chú thích, lượt xem của chủ', () => {
    setup([moment('a'), moment('b')], 1);
    expect(screen.getByText('Chú thích b')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Thị Lan')).toBeInTheDocument();
    expect(screen.getByText('2 giờ trước')).toBeInTheDocument();
    expect(screen.getByText('👁 7 lượt xem')).toBeInTheDocument();
  });

  it('ảnh tự chuyển sau 5 giây; hết moment cuối thì đóng', () => {
    const { onClose } = setup([moment('a'), moment('b')]);
    act(() => vi.advanceTimersByTime(5100));
    expect(screen.getByText('Chú thích b')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(5100));
    expect(onClose).toHaveBeenCalled();
  });

  it('tạm dừng thì không tự chuyển', () => {
    setup([moment('a'), moment('b')]);
    fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng' }));
    act(() => vi.advanceTimersByTime(8000));
    expect(screen.getByText('Chú thích a')).toBeInTheDocument();
  });

  it('phím → / ← chuyển moment, Esc đóng', () => {
    const { onClose } = setup([moment('a'), moment('b'), moment('c')]);
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText('Chú thích c')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(screen.getByText('Chú thích b')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('hiện tác phẩm gắn kèm dạng liên kết; bấm Xóa gọi onDelete', () => {
    const m = moment('a', { artworks: [{ id: 'art1', title: 'Phố cổ', coverImageUrl: null }] });
    const { onDelete } = setup([m]);
    expect(screen.getByRole('link', { name: 'Phố cổ' })).toHaveAttribute('href', '/artworks/art1');
    fireEvent.click(screen.getByRole('button', { name: 'Xóa moment' }));
    expect(onDelete).toHaveBeenCalledWith(m);
  });

  it('khóa cuộn trang khi mở, trả lại khi đóng', () => {
    const { unmount } = render(
      <MemoryRouter>
        <MomentViewer moments={[moment('a')]} startIndex={0} onClose={() => {}} />
      </MemoryRouter>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});
