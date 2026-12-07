import type { Comment } from './types';

/** Thời gian tương đối: "Vừa xong", "3 phút trước", "Hôm qua", ngày đầy đủ khi quá 7 ngày. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const sec = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 1000));
  if (sec < 60) return 'Vừa xong';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} phút trước`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} giờ trước`;

  // so theo ngày lịch (giờ địa phương) để "Hôm qua" đúng cả khi chưa đủ 48 giờ
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 1) return 'Hôm qua';
  if (days <= 7) return `${days} ngày trước`;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Thêm vào cuối danh sách nếu chưa có (tránh trùng khi trang kế tiếp trả lại bình luận vừa đăng). */
export function appendUnique(list: Comment[], extra: Comment[]): Comment[] {
  const seen = new Set(list.map((c) => c.id));
  return [...list, ...extra.filter((c) => !seen.has(c.id))];
}
