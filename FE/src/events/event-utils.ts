import { ApiError } from '../lib/api';

/** Chuỗi lỗi để hiện cho người dùng (gộp chi tiết validate từ API). */
export const errorText = (e: unknown, fallback: string) =>
  e instanceof ApiError ? [e.message, ...e.details].join(' · ') : fallback;

/** Sao chép link sự kiện; trả về true nếu thành công. */
export async function copyEventLink(id: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/events/${id}`);
    return true;
  } catch {
    return false;
  }
}
