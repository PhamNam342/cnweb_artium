import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/auth-context';
import { ApiError } from '../../lib/api';
import { commentsApi } from '../social-api';
import { CommentThread } from './CommentThread';
import type { Comment } from './types';
import { relativeTime } from './utils';

vi.mock('../social-api', () => ({
  commentsApi: {
    list: vi.fn(),
    replies: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));

const api = vi.mocked(commentsApi);

function comment(over: Partial<Comment> & { id: string }): Comment {
  return {
    author: { fullName: 'Trần Minh', avatarUrl: null },
    content: `Nội dung ${over.id}`,
    parentId: null,
    replyCount: 0,
    likeCount: 0,
    likedByMe: false,
    createdAt: new Date().toISOString(),
    editedAt: null,
    deleted: false,
    canEdit: false,
    canDelete: false,
    ...over,
  };
}

const page = (items: Comment[]) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: 1,
});

function renderThread(items: Comment[], loggedIn = true) {
  api.list.mockResolvedValue(page(items));
  const value = { user: loggedIn ? { id: 'me' } : null } as unknown as AuthContextValue;
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={value}>
        <CommentThread targetType="artwork" targetId="a1" totalCount={items.length} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const composer = () => screen.getByRole('textbox', { name: 'Viết bình luận' });

describe('CommentThread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('tiêu đề hiện số bình luận và nội dung hiển thị nguyên văn (không render HTML)', async () => {
    renderThread([comment({ id: 'c1', content: '<b>đậm</b>\ndòng hai' })]);
    expect(await screen.findByText('Bình luận (1)')).toBeInTheDocument();
    const body = screen.getByText((_, el) => el?.className === 'comment__body');
    expect(body.textContent).toBe('<b>đậm</b>\ndòng hai');
    expect(body.querySelector('b')).toBeNull();
  });

  it('Enter gửi, Shift+Enter xuống dòng không gửi', async () => {
    const user = userEvent.setup();
    renderThread([]);
    api.create.mockResolvedValue(comment({ id: 'new', content: 'abc\ndef' }));
    await screen.findByText('Chưa có bình luận nào. Hãy là người đầu tiên.');

    await user.type(composer(), 'abc{Shift>}{Enter}{/Shift}def');
    expect(api.create).not.toHaveBeenCalled();
    expect(composer()).toHaveValue('abc\ndef');

    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({
        targetType: 'artwork',
        targetId: 'a1',
        content: 'abc\ndef',
      }),
    );
    // gửi xong: hiện ngay trong danh sách và xóa ô nhập
    expect(
      screen.getByText(
        (_, el) => el?.className === 'comment__body' && el.textContent === 'abc\ndef',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(composer()).toHaveValue(''));
    expect(screen.getByText('Bình luận (1)')).toBeInTheDocument();
  });

  it('chặn gửi khi rỗng và khi quá 1000 ký tự', async () => {
    const user = userEvent.setup();
    renderThread([]);
    await screen.findByText(/Chưa có bình luận/);
    const send = screen.getByRole('button', { name: 'Gửi' });
    expect(send).toBeDisabled();

    await user.type(composer(), '   ');
    await user.keyboard('{Enter}');
    expect(send).toBeDisabled();

    fireEvent.change(composer(), { target: { value: 'x'.repeat(1001) } });
    expect(send).toBeDisabled();
    expect(screen.getByText('1001/1000')).toHaveClass('composer__count--over');
    await user.type(composer(), '{Enter}');
    expect(api.create).not.toHaveBeenCalled();

    fireEvent.change(composer(), { target: { value: 'x'.repeat(1000) } });
    expect(send).toBeEnabled();
    expect(screen.getByText('1000/1000')).not.toHaveClass('composer__count--over');
  });

  it('lỗi API giữ lại chữ đã gõ và hiện lỗi dưới ô', async () => {
    const user = userEvent.setup();
    renderThread([]);
    api.create.mockRejectedValue(new ApiError(429, 'Bạn thao tác quá nhanh'));
    await screen.findByText(/Chưa có bình luận/);
    await user.type(composer(), 'chữ quan trọng');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Bạn thao tác quá nhanh');
    expect(composer()).toHaveValue('chữ quan trọng');
  });

  it('chỉ hiện Sửa / Xóa theo canEdit / canDelete; bình luận người khác có "Báo cáo"', async () => {
    const user = userEvent.setup();
    renderThread([
      comment({ id: 'mine', canEdit: true, canDelete: true }),
      comment({ id: 'owner', canEdit: false, canDelete: true }),
      comment({ id: 'other', canEdit: false, canDelete: false }),
    ]);
    await screen.findByText('Nội dung mine');
    const menus = screen.getAllByRole('button', { name: 'Thao tác với bình luận' });
    expect(menus).toHaveLength(3); // "other" chỉ có Báo cáo

    await user.click(menus[0]);
    let list = screen.getByRole('menu');
    expect(within(list).getByRole('menuitem', { name: 'Sửa' })).toBeInTheDocument();
    expect(within(list).getByRole('menuitem', { name: 'Xóa' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(menus[1]);
    list = screen.getByRole('menu');
    expect(within(list).queryByRole('menuitem', { name: 'Sửa' })).not.toBeInTheDocument();
    expect(within(list).getByRole('menuitem', { name: 'Xóa' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(menus[2]);
    list = screen.getByRole('menu');
    expect(within(list).queryByRole('menuitem', { name: 'Xóa' })).not.toBeInTheDocument();
    await user.click(within(list).getByRole('menuitem', { name: 'Báo cáo' }));
    expect(screen.getByRole('dialog', { name: 'Báo cáo bình luận' })).toBeInTheDocument();
  });

  it('xóa câu gốc còn trả lời => hiện "Bình luận đã bị xóa"; không còn trả lời => biến mất', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    api.remove.mockResolvedValue(undefined);
    renderThread([
      comment({ id: 'withReply', replyCount: 2, canEdit: true, canDelete: true }),
      comment({ id: 'alone', canEdit: true, canDelete: true }),
    ]);
    await screen.findByText('Nội dung withReply');

    const menuOf = (text: string) =>
      within(screen.getByText(text).closest('.comment') as HTMLElement).getByRole('button', {
        name: 'Thao tác với bình luận',
      });

    await user.click(menuOf('Nội dung withReply'));
    await user.click(screen.getByRole('menuitem', { name: 'Xóa' }));
    expect(await screen.findByText('Bình luận đã bị xóa')).toBeInTheDocument();
    expect(screen.queryByText('Nội dung withReply')).not.toBeInTheDocument();
    expect(screen.getByText('Xem 2 câu trả lời')).toBeInTheDocument();

    await user.click(menuOf('Nội dung alone'));
    await user.click(screen.getByRole('menuitem', { name: 'Xóa' }));
    await waitFor(() => expect(screen.queryByText('Nội dung alone')).not.toBeInTheDocument());
    expect(screen.getAllByText('Bình luận đã bị xóa')).toHaveLength(1);
    expect(api.remove).toHaveBeenCalledTimes(2);
  });

  it('khách chưa đăng nhập: không có ô nhập, có lời mời đăng nhập', async () => {
    renderThread([comment({ id: 'c1' })], false);
    await screen.findByText('Nội dung c1');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', { name: 'Trả lời' })).not.toBeInTheDocument();
  });

  it('trả lời: tải câu trả lời và hiện thụt vào, trả lời mới hiện ngay dưới câu gốc', async () => {
    const user = userEvent.setup();
    renderThread([comment({ id: 'root', replyCount: 1 })]);
    api.replies.mockResolvedValue(page([comment({ id: 'r1', parentId: 'root' })]));
    await screen.findByText('Nội dung root');

    await user.click(screen.getByRole('button', { name: 'Xem 1 câu trả lời' }));
    expect(await screen.findByText('Nội dung r1')).toBeInTheDocument();

    api.create.mockResolvedValue(comment({ id: 'r2', parentId: 'root', content: 'trả lời mới' }));
    const replyButtons = screen.getAllByRole('button', { name: 'Trả lời' });
    await user.click(replyButtons[0]);
    expect(screen.getByText(/Đang trả lời/)).toBeInTheDocument();
    await user.type(
      screen.getByRole('textbox', { name: 'Viết câu trả lời' }),
      'trả lời mới{Enter}',
    );
    expect(await screen.findByText('trả lời mới')).toBeInTheDocument();
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: 'root', content: 'trả lời mới' }),
    );
  });
});

describe('relativeTime', () => {
  const now = new Date(2026, 10, 20, 12, 0, 0);
  const at = (ms: number) => new Date(now.getTime() - ms).toISOString();

  it('phút, giờ, hôm qua, ngày đầy đủ khi quá 7 ngày', () => {
    expect(relativeTime(at(10_000), now)).toBe('Vừa xong');
    expect(relativeTime(at(3 * 60_000), now)).toBe('3 phút trước');
    expect(relativeTime(at(5 * 3600_000), now)).toBe('5 giờ trước');
    expect(relativeTime(new Date(2026, 10, 19, 8, 0).toISOString(), now)).toBe('Hôm qua');
    expect(relativeTime(new Date(2026, 10, 16, 8, 0).toISOString(), now)).toBe('4 ngày trước');
    expect(relativeTime(new Date(2026, 10, 1, 8, 0).toISOString(), now)).toBe('01/11/2026');
  });
});
