import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/auth-context';
import type { User } from '../../lib/types';
import { compactCount } from './count';
import { LikeButton } from './LikeButton';

const mocks = vi.hoisted(() => ({ like: vi.fn(), unlike: vi.fn() }));
vi.mock('../social-api', () => ({
  reactionsApi: { like: mocks.like, unlike: mocks.unlike },
}));

afterEach(() => vi.clearAllMocks());

function renderButton(liked = false, count = 3) {
  return render(
    <AuthContext.Provider value={{ user: { id: 'u1' } as User } as unknown as AuthContextValue}>
      <MemoryRouter>
        <LikeButton targetType="artwork" targetId="a1" initial={{ liked, count }} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('LikeButton', () => {
  it('bấm => đổi ngay trước khi API trả về, rồi chốt theo số của server', async () => {
    let resolve!: (v: { liked: boolean; count: number }) => void;
    mocks.like.mockReturnValue(new Promise((r) => (resolve = r)));
    renderButton();
    await userEvent.click(screen.getByRole('button'));
    const btn = screen.getByRole('button', { name: 'Bỏ thích (4)' });
    expect(btn).toHaveAttribute('aria-pressed', 'true');
    resolve({ liked: true, count: 9 });
    expect(await screen.findByRole('button', { name: 'Bỏ thích (9)' })).toBeInTheDocument();
    expect(mocks.like).toHaveBeenCalledWith('artwork', 'a1');
  });

  it('API lỗi => trả về như cũ', async () => {
    mocks.unlike.mockRejectedValue(new Error('x'));
    renderButton(true, 5);
    await userEvent.click(screen.getByRole('button'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Bỏ thích (5)' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  });

  it('bấm liên tục khi đang gửi => chỉ gọi API một lần', async () => {
    mocks.like.mockReturnValue(new Promise(() => undefined));
    renderButton();
    const btn = screen.getByRole('button');
    await userEvent.click(btn);
    await userEvent.click(btn);
    await userEvent.click(btn);
    expect(mocks.like).toHaveBeenCalledTimes(1);
  });

  it('rút gọn số lớn', () => {
    expect(compactCount(999)).toBe('999');
    expect(compactCount(1234)).toBe('1,2 N');
    expect(compactCount(2000)).toBe('2 N');
    expect(compactCount(12500)).toBe('12 N');
  });
});
