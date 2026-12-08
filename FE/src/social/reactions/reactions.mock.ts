import type { LikeTargetType, ReactionState } from '../social-api';

/**
 * Dữ liệu giả cho nút tym ("like"), bật bằng VITE_SOCIAL_MOCK=true (không cần social service).
 * - Lưu trạng thái trong một Map (chỉ sống trong phiên làm việc của trình duyệt).
 * - Trễ 300 ms để giống mạng thật.
 * - 10% lần like/unlike bị lỗi để thử phần "trả lại trạng thái cũ" của LikeButton.
 * - Giữ quy tắc của backend: like trùng không tăng số; unlike khi chưa like vẫn trả liked: false.
 */

const DELAY_MS = 300;
const FAIL_RATE = 0.1;

const delay = () => new Promise((resolve) => setTimeout(resolve, DELAY_MS));
const maybeFail = () => {
  if (Math.random() < FAIL_RATE) throw new Error('Không thực hiện được, thử lại');
};

const store = new Map<string, ReactionState>();
const keyOf = (type: LikeTargetType, id: string) => `${type}:${id}`;
const stateOf = (type: LikeTargetType, id: string): ReactionState =>
  store.get(keyOf(type, id)) ?? { liked: false, count: 0 };

export const reactionsMock = {
  async get(type: LikeTargetType, id: string): Promise<ReactionState> {
    await delay();
    return stateOf(type, id);
  },

  async like(type: LikeTargetType, id: string): Promise<ReactionState> {
    await delay();
    maybeFail();
    const k = keyOf(type, id);
    const cur = stateOf(type, id);
    const next: ReactionState = cur.liked ? cur : { liked: true, count: cur.count + 1 };
    store.set(k, next);
    return next;
  },

  async unlike(type: LikeTargetType, id: string): Promise<ReactionState> {
    await delay();
    maybeFail();
    const k = keyOf(type, id);
    const cur = stateOf(type, id);
    const next: ReactionState = !cur.liked
      ? cur
      : { liked: false, count: Math.max(0, cur.count - 1) };
    store.set(k, next);
    return next;
  },

  async status(type: LikeTargetType, ids: string[]): Promise<Record<string, ReactionState>> {
    await delay();
    return Object.fromEntries(ids.map((id) => [id, stateOf(type, id)]));
  },
};
