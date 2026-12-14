import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/auth-context';
import type { User } from '../../lib/types';
import { conversationsApi, type Conversation } from './conversations-api';
import { MessagesPage } from './MessagesPage';

vi.mock('./conversations-api', () => ({
  conversationsApi: {
    list: vi.fn(),
    detail: vi.fn(),
    messages: vi.fn(),
    send: vi.fn(),
    read: vi.fn(),
    mute: vi.fn(),
    edit: vi.fn(),
    remove: vi.fn(),
    unreadCount: vi.fn(),
    open: vi.fn(),
  },
}));

const api = vi.mocked(conversationsApi);
const conversation: Conversation = {
  id: 'conversation-1',
  type: 'direct',
  title: null,
  otherParticipant: {
    id: 'artist-1',
    displayName: 'Nguyễn Lan',
    avatarUrl: null,
    slug: 'lan',
  },
  lastMessage: null,
  unreadCount: 0,
  mutedUntil: null,
  lastMessageAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const user = {
  id: 'buyer-1',
  fullName: 'Người mua',
  avatarUrl: null,
} as User;

function renderMessages(initialEntry: string) {
  const auth = { user } as AuthContextValue;
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider value={auth}>
        <Routes>
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/messages/:id" element={<MessagesPage />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe('MessagesPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.list.mockResolvedValue({ items: [conversation], nextCursor: null });
  });

  it('hiện danh sách hội thoại và tìm theo tên người trò chuyện', async () => {
    const userActions = userEvent.setup();
    renderMessages('/messages');

    expect(await screen.findByRole('button', { name: /Nguyễn Lan/ })).toBeInTheDocument();
    await userActions.type(
      screen.getByRole('textbox', { name: 'Tìm hội thoại theo tên' }),
      'không có',
    );
    expect(screen.getByText('Không tìm thấy hội thoại.')).toBeInTheDocument();
  });

  it('mở hội thoại, hiển thị tin nhắn và gửi tin mới', async () => {
    const userActions = userEvent.setup();
    api.detail.mockResolvedValue(conversation);
    api.messages.mockResolvedValue({ items: [], nextBefore: null });
    api.send.mockImplementation(async (_id, body) => ({
      id: 'message-1',
      conversationId: conversation.id,
      sender: { id: user.id, displayName: user.fullName, avatarUrl: user.avatarUrl },
      type: 'text',
      content: body.type === 'text' ? body.content : null,
      editedAt: null,
      deleted: false,
      createdAt: '2026-12-09T10:00:00.000Z',
    }));
    renderMessages('/messages/conversation-1');

    expect(await screen.findAllByText('Nguyễn Lan')).toHaveLength(2);
    const composer = screen.getByRole('textbox', { name: 'Nội dung tin nhắn' });
    await userActions.type(composer, 'Xin chào');
    await userActions.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(api.send).toHaveBeenCalledWith('conversation-1', {
        type: 'text',
        content: 'Xin chào',
        replyToId: undefined,
      }),
    );
    expect(await screen.findByText('Xin chào')).toBeInTheDocument();
  });

  it('kiểu Messenger: tin mình bên phải, gộp cụm tin liên tiếp, mốc giờ ở giữa, emoji to', async () => {
    const msg = (id: string, senderId: string, content: string, createdAt: string) => ({
      id,
      conversationId: conversation.id,
      sender: {
        id: senderId,
        displayName: senderId === user.id ? user.fullName : 'Nguyễn Lan',
        avatarUrl: null,
      },
      type: 'text' as const,
      content,
      editedAt: null,
      deleted: false,
      createdAt,
    });
    api.detail.mockResolvedValue(conversation);
    api.messages.mockResolvedValue({
      items: [
        msg('m1', 'artist-1', 'Chào bạn', '2026-12-09T10:00:00.000Z'),
        msg('m2', 'artist-1', 'Tranh còn nhé', '2026-12-09T10:01:00.000Z'),
        msg('m3', user.id, 'Cảm ơn chị', '2026-12-09T10:02:00.000Z'),
        msg('m4', user.id, '😊', '2026-12-09T11:00:00.000Z'),
      ],
      nextBefore: null,
    });
    renderMessages('/messages/conversation-1');

    const row = async (text: string) =>
      (await screen.findByText(text)).closest('article') as HTMLElement;
    const first = await row('Chào bạn');
    const second = await row('Tranh còn nhé');
    const mine = await row('Cảm ơn chị');
    expect(first.className).toContain('message-row--first');
    expect(first.className).not.toContain('message-row--last');
    expect(second.className).toContain('message-row--last');
    expect(mine.className).toContain('message-row--mine');
    // Cách nhau > 15 phút => 2 mốc thời gian ở giữa
    expect(screen.getAllByRole('separator')).toHaveLength(2);
    expect((await row('😊')).querySelector('.message-bubble--emoji')).not.toBeNull();
  });
});
