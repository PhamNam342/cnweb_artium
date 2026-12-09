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
});
