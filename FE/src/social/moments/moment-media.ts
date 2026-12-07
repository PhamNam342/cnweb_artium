import type { MomentMediaType } from '../types';

/** Giới hạn của moment — khớp backend (apps/social/src/moments/moment-rules.ts). Backend vẫn kiểm lại. */
export const MOMENT_LIMITS = {
  maxImageBytes: 10 * 1024 * 1024,
  maxVideoBytes: 100 * 1024 * 1024,
  maxVideoSeconds: 60,
  maxCaption: 500,
  maxArtworks: 5,
  imageFormats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic'],
  videoFormats: ['mp4', 'mov', 'webm'],
} as const;

const VIDEO_MIME: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

export const MOMENT_ACCEPT = [
  ...MOMENT_LIMITS.imageFormats.map((f) => `.${f}`),
  ...MOMENT_LIMITS.videoFormats.map((f) => `.${f}`),
  'image/*',
  'video/mp4',
  'video/quicktime',
  'video/webm',
].join(',');

const ext = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

/** Ảnh hay video, hoặc lý do không nhận (loại / dung lượng). Thời lượng video kiểm riêng (cần đọc file). */
export function classifyFile(
  file: File,
): { type: MomentMediaType; error?: undefined } | { type?: undefined; error: string } {
  const e = ext(file.name);
  const isVideo =
    file.type.startsWith('video/') || (MOMENT_LIMITS.videoFormats as readonly string[]).includes(e);
  if (isVideo) {
    const fmt = VIDEO_MIME[file.type] ?? e;
    if (!(MOMENT_LIMITS.videoFormats as readonly string[]).includes(fmt)) {
      return { error: 'Video phải là MP4, MOV hoặc WEBM' };
    }
    if (file.size > MOMENT_LIMITS.maxVideoBytes) {
      return { error: `Video tối đa ${MOMENT_LIMITS.maxVideoBytes / 1024 / 1024} MB` };
    }
    return { type: 'video' };
  }
  const isImage =
    file.type.startsWith('image/') || (MOMENT_LIMITS.imageFormats as readonly string[]).includes(e);
  if (!isImage)
    return { error: 'Chỉ nhận ảnh (JPG, PNG, WEBP, GIF, HEIC) hoặc video (MP4, MOV, WEBM)' };
  if (file.size > MOMENT_LIMITS.maxImageBytes) {
    return { error: `Ảnh tối đa ${MOMENT_LIMITS.maxImageBytes / 1024 / 1024} MB` };
  }
  return { type: 'image' };
}

/**
 * Đọc thời lượng video (giây) bằng thẻ <video> ẩn.
 * Một số file (webm, video quay từ điện thoại) báo duration = Infinity lúc đầu: tua tới cuối để trình duyệt
 * tính lại. Vẫn không biết thì trả null — backend sẽ kiểm thời lượng thật sau khi upload.
 */
export function readVideoDuration(file: File, timeoutMs = 8000): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    let settled = false;
    const finish = (value: number | null, error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const finite = () =>
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
    video.onloadedmetadata = () => {
      const d = finite();
      if (d !== null) return finish(d);
      video.ondurationchange = () => {
        const again = finite();
        if (again !== null) finish(again);
      };
      video.currentTime = Number.MAX_SAFE_INTEGER;
    };
    video.onerror = () => finish(null, new Error('Không đọc được video này'));
    video.src = url;
  });
}

/** 45 → "0:45", 61 → "1:01". */
export function formatDuration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "Còn 22 giờ" / "Còn 15 phút" / "Hết hạn 3 giờ trước" / "Hết hạn ngày 20/11". */
export function expiryLabel(expiresAt: string, now = Date.now()): string {
  const diff = Date.parse(expiresAt) - now;
  const min = Math.round(Math.abs(diff) / 60_000);
  const span = min < 60 ? `${Math.max(1, min)} phút` : `${Math.round(min / 60)} giờ`;
  if (diff > 0) return `Còn ${span}`;
  if (min < 24 * 60) return `Hết hạn ${span} trước`;
  const d = new Date(expiresAt);
  return `Hết hạn ngày ${d.getDate()}/${d.getMonth() + 1}`;
}

/** "Vừa xong" / "5 phút trước" / "3 giờ trước" / "2 ngày trước". */
export function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  if (min < 1) return 'Vừa xong';
  if (min < 60) return `${min} phút trước`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.floor(h / 24)} ngày trước`;
}

/** Ảnh hiển thị bao lâu trước khi tự chuyển sang moment tiếp theo. */
export const IMAGE_DURATION_MS = 5000;
