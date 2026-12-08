import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactionsMock } from './reactions.mock';

/**
 * Kiểm tra quy tắc của mock tym: like trùng không tăng, unlike khi chưa like vẫn 200,
 * status trả đủ id, và ~10% lần like/unlike bị lỗi (để LikeButton thử phần trả lại trạng thái).
 */
describe('reactionsMock', () => {
  beforeEach(() => {
    // 0.5 >= 0.1 nên maybeFail() không kích hoạt; test lỗi bên dưới tự ghi đè.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterEach(() => vi.restoreAllMocks());

  it('like trùng không tăng; unlike giảm đúng', async () => {
    expect(await reactionsMock.like('artwork', 'a1')).toEqual({ liked: true, count: 1 });
    expect(await reactionsMock.like('artwork', 'a1')).toEqual({ liked: true, count: 1 });
    expect(await reactionsMock.unlike('artwork', 'a1')).toEqual({ liked: false, count: 0 });
    expect(await reactionsMock.unlike('artwork', 'a1')).toEqual({ liked: false, count: 0 });
  });

  it('get/status trả đủ id; id chưa like => liked false, count 0', async () => {
    await reactionsMock.like('artwork', 'a2');
    expect(await reactionsMock.get('artwork', 'a2')).toEqual({ liked: true, count: 1 });
    expect(await reactionsMock.status('artwork', ['a2', 'a3'])).toEqual({
      a2: { liked: true, count: 1 },
      a3: { liked: false, count: 0 },
    });
  });

  it('10% lần like/unlike bị lỗi (Math.random < 0.1)', async () => {
    vi.mocked(Math.random).mockReturnValue(0.05);
    await expect(reactionsMock.like('artwork', 'a4')).rejects.toThrow(
      'Không thực hiện được, thử lại',
    );
  });
});
