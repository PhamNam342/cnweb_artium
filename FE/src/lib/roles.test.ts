import { describe, expect, it } from 'vitest';
import { canBuy } from './roles';

describe('canBuy (tách bạch vai trò)', () => {
  it('chỉ nhà sưu tầm mua được; khách chưa đăng nhập vẫn thấy nút mua', () => {
    expect(canBuy({ role: 'collector' })).toBe(true);
    expect(canBuy(null)).toBe(true);
    expect(canBuy({ role: 'seller' })).toBe(false);
    expect(canBuy({ role: 'admin' })).toBe(false);
  });
});
