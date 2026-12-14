import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../auth/auth-context';
import type { User } from '../lib/types';
import { AccountInfoSection } from './AccountInfoSection';

const m = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  api: m.api,
}));

const user = {
  id: 'u1',
  fullName: 'Lê Hoàng Anh',
  email: 'buyer@artium.vn',
  phone: null,
  city: 'TP. Hồ Chí Minh',
  interests: ['son-dau'],
} as unknown as User;

function setup() {
  const updateUser = vi.fn();
  render(
    <AuthContext.Provider value={{ user, updateUser } as unknown as AuthContextValue}>
      <AccountInfoSection rows={[['Email', user.email]]} />
    </AuthContext.Provider>,
  );
  return updateUser;
}

afterEach(() => vi.clearAllMocks());

describe('AccountInfoSection', () => {
  it('chỉnh sửa họ tên, SĐT, thành phố, sở thích rồi lưu', async () => {
    const saved = { ...user, fullName: 'Lê Anh', phone: '0912345678', city: 'Hà Nội' };
    m.api.mockResolvedValue(saved);
    const updateUser = setup();
    expect(screen.getByText('buyer@artium.vn')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));

    const name = screen.getByLabelText('Họ và tên');
    expect(name).toHaveValue('Lê Hoàng Anh');
    await userEvent.clear(name);
    await userEvent.type(name, 'Lê Anh');
    await userEvent.type(screen.getByLabelText('Số điện thoại'), '0912 345 678');
    const city = screen.getByLabelText('Thành phố');
    await userEvent.clear(city);
    await userEvent.type(city, 'Hà Nội');
    await userEvent.click(screen.getByRole('button', { name: 'Sơn mài' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tranh sơn dầu' }));
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() =>
      expect(m.api).toHaveBeenCalledWith('/users/me', {
        method: 'PATCH',
        body: {
          fullName: 'Lê Anh',
          phone: '0912 345 678',
          city: 'Hà Nội',
          interests: ['son-mai'],
        },
      }),
    );
    expect(updateUser).toHaveBeenCalledWith(saved);
    expect(await screen.findByText('Đã lưu thông tin tài khoản.')).toBeInTheDocument();
  });

  it('báo lỗi tại ô khi SĐT sai hoặc tên quá ngắn, không gọi API', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
    const name = screen.getByLabelText('Họ và tên');
    await userEvent.clear(name);
    await userEvent.type(name, 'A');
    await userEvent.type(screen.getByLabelText('Số điện thoại'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(screen.getByText('Họ tên từ 2 đến 255 ký tự')).toBeInTheDocument();
    expect(screen.getByText('Số điện thoại không hợp lệ (VD: 0912 345 678)')).toBeInTheDocument();
    expect(m.api).not.toHaveBeenCalled();
  });
});
