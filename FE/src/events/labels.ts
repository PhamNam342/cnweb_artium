import type { EventLocation, EventSummary, EventType, RegistrationStatus } from './types';

export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  exhibition: 'Triển lãm',
  opening: 'Khai mạc',
  workshop: 'Workshop',
  talk: 'Talk',
  online: 'Online',
};

export const EVENT_STATUS_LABEL = {
  draft: 'Nháp',
  published: 'Đã đăng',
  cancelled: 'Đã hủy',
  completed: 'Đã kết thúc',
} as const;

export const REGISTRATION_LABEL: Record<RegistrationStatus, string> = {
  registered: 'Đã đăng ký',
  waitlisted: 'Danh sách chờ',
  cancelled: 'Đã hủy',
};

export const MAX_GUESTS = 4;
export const COVER_MAX_BYTES = 10 * 1024 * 1024;

const TZ = 'Asia/Ho_Chi_Minh';

function parts(iso: string, timeZone: string) {
  const d = new Date(iso);
  const get = (o: Intl.DateTimeFormatOptions) => {
    const map: Record<string, string> = {};
    for (const p of new Intl.DateTimeFormat('vi-VN', { timeZone, ...o }).formatToParts(d)) {
      map[p.type] = p.value;
    }
    return map;
  };
  const n = get({ day: '2-digit', month: '2-digit', year: 'numeric' });
  const t = get({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const w = get({ weekday: 'long' });
  const m = get({ month: 'short' });
  return {
    day: `${n.day}/${n.month}/${n.year}`,
    shortDay: `${n.day}/${n.month}`,
    time: `${t.hour}:${t.minute}`,
    weekday: w.weekday,
    dayNum: n.day,
    month: m.month,
  };
}

/** "Thứ bảy, 15/12/2026 · 18:00 – 21:00" hoặc "15/12 18:00 – 20/12/2026 21:00" nếu nhiều ngày. */
export function formatRange(startsAt: string, endsAt: string, timeZone = TZ): string {
  const s = parts(startsAt, timeZone);
  const e = parts(endsAt, timeZone);
  const weekday = s.weekday.charAt(0).toUpperCase() + s.weekday.slice(1);
  if (s.day === e.day) return `${weekday}, ${s.day} · ${s.time} – ${e.time}`;
  return `${s.shortDay} ${s.time} – ${e.day} ${e.time}`;
}

/** Gọn cho thẻ: "Thứ sáu, 11/12 · 20:00" hoặc "13/12 – 16/12" nếu nhiều ngày. */
export function formatShort(startsAt: string, endsAt: string, timeZone = TZ): string {
  const s = parts(startsAt, timeZone);
  const e = parts(endsAt, timeZone);
  if (s.day !== e.day) return `${s.shortDay} – ${e.shortDay} · từ ${s.time}`;
  const weekday = s.weekday.charAt(0).toUpperCase() + s.weekday.slice(1);
  return `${weekday}, ${s.shortDay} · ${s.time}`;
}

/** Ô ngày trên thẻ (Figma "Labels"): { month: "Th12", day: "15" }. */
export function dateBadge(iso: string, timeZone = TZ): { day: string; month: string } {
  const p = parts(iso, timeZone);
  return { day: p.dayNum, month: `Th${Number(p.shortDay.split('/')[1])}` };
}

export function formatDateTime(iso: string, timeZone = TZ): string {
  const p = parts(iso, timeZone);
  return `${p.time} ${p.day}`;
}

/** Dòng phụ trên thẻ: "ONLINE" hoặc tên địa điểm / thành phố (phần cuối địa chỉ). */
export function locationShort(l: EventLocation): string {
  if (l.mode === 'online') return 'Online';
  if (l.address) {
    const parts = l.address
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    return parts[parts.length - 1] ?? l.address;
  }
  return l.venue ?? '';
}

/** "Thứ Bảy, 13 tháng 12, 2026 – Thứ Ba, 16 tháng 12, 2026" (bỏ phần sau nếu cùng ngày). */
export function formatDateSpan(startsAt: string, endsAt: string, timeZone = TZ): string {
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat('vi-VN', {
      timeZone,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(iso));
  const a = fmt(startsAt);
  const b = fmt(endsAt);
  return a === b ? a : `${a} – ${b}`;
}

/** "08:00 – 17:00". */
export function formatTimeSpan(startsAt: string, endsAt: string, timeZone = TZ): string {
  return `${parts(startsAt, timeZone).time} – ${parts(endsAt, timeZone).time}`;
}

export function locationText(l: EventLocation): string {
  if (l.mode === 'online') return 'Online';
  return [l.venue, l.address].filter(Boolean).join(' · ') || 'Chưa có địa điểm';
}

export function seatsText(e: Pick<EventSummary, 'capacity' | 'seatsLeft' | 'registeredCount'>) {
  if (e.capacity === null) return `${e.registeredCount} người đã đăng ký`;
  if (e.seatsLeft === 0) return 'Đã hết chỗ';
  return `Còn ${e.seatsLeft}/${e.capacity} chỗ`;
}

/** ISO → ["YYYY-MM-DD", "HH:MM"] theo giờ máy, cho <input type="date"> và <input type="time">. */
export function splitLocal(iso: string | null): [string, string] {
  const v = toLocalInput(iso);
  return v ? [v.slice(0, 10), v.slice(11, 16)] : ['', ''];
}

/** Ghép ngày + giờ (giờ máy) → ISO; thiếu ngày => null. */
export function joinLocal(date: string, time: string, fallbackTime = '00:00'): string | null {
  if (!date) return null;
  return fromLocalInput(`${date}T${time || fallbackTime}`);
}

/** ISO → giá trị cho <input type="datetime-local"> theo giờ máy. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
