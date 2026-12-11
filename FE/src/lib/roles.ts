import type { User } from './types';

/**
 * Tách bạch vai trò: chỉ nhà sưu tầm mua hàng (giỏ hàng, đặt hàng, trả hóa đơn).
 * Khách chưa đăng nhập vẫn thấy nút mua (bấm sẽ chuyển tới đăng nhập).
 */
export const canBuy = (user: Pick<User, 'role'> | null | undefined): boolean =>
  !user || user.role === 'collector';

export const BUYER_ONLY_NOTE =
  'Tài khoản nghệ sĩ / quản trị dùng để bán và quản lý, không mua hàng được. Hãy dùng tài khoản nhà sưu tầm để mua.';
