import type { AudienceSelection } from '../crm/AudienceInviteModal';
import { crmApi } from '../crm/crm-api';
import { ApiError } from '../lib/api';
import type { EventDetail, InviteRecipient } from './types';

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

/** Link "Thêm vào Google Calendar" (giờ UTC dạng 20261215T110000Z). */
export function calendarUrl(e: EventDetail): string {
  const t = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${t(e.startsAt)}/${t(e.endsAt)}`,
    details: `${window.location.origin}/events/${e.id}`,
    location:
      e.location.mode === 'online'
        ? 'Online'
        : [e.location.venue, e.location.address].filter(Boolean).join(', '),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export interface InviteResult {
  invited: number;
  skipped: number;
  failed: number;
}

/** "Đã gửi 5 lời mời · bỏ qua 1 (đã mời trước đó) · 1 email gửi lỗi". */
export function inviteNotice(r: InviteResult): string {
  const parts = [`Đã gửi ${r.invited} lời mời`];
  if (r.skipped) parts.push(`bỏ qua ${r.skipped} (đã mời trước đó)`);
  if (r.failed) parts.push(`${r.failed} email gửi lỗi — xem ở danh sách Khách`);
  return parts.join(' · ') + '.';
}

/** Đổi lựa chọn trong modal thành danh sách email (khách / nhóm qua CRM + email nhập tay). */
export async function recipientsOf(s: AudienceSelection): Promise<InviteRecipient[]> {
  const out = new Map<string, InviteRecipient>();
  if (s.allContacts || s.contactIds.length || s.segmentIds.length) {
    const r = await crmApi.resolveAudience({
      contactIds: s.contactIds,
      segmentIds: s.segmentIds,
      ...(s.allContacts ? { allContacts: true } : {}),
    });
    for (const x of r.recipients) out.set(x.email, { email: x.email, name: x.name });
  }
  for (const e of s.emails) if (!out.has(e)) out.set(e, { email: e });
  return [...out.values()];
}
