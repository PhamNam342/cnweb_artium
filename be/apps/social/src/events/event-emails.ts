import {
  emailButton,
  emailDetail,
  emailLayout,
  escapeHtml,
  textToHtml,
} from '@app/mail';
import type { EventLocation } from './entities/event.entity';

/** "10:00 15/01/2027" theo múi giờ của sự kiện. */
export function formatEventTime(d: Date, timeZone: string): string {
  try {
    return d.toLocaleString('vi-VN', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return d.toISOString();
  }
}

export function locationText(loc: EventLocation): string {
  if (loc.mode === 'online') return 'Online';
  return [loc.venue, loc.address].filter(Boolean).join(', ') || '—';
}

/**
 * Email mời (Figma "Invitation email sent to the invitee").
 * Tiêu đề: "Lời mời tham dự: [Tên sự kiện]".
 */
export function eventInviteEmail(opts: {
  recipientName: string | null;
  hostName: string;
  title: string;
  location: EventLocation;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  rsvpUrl: string;
  /** Lời nhắn riêng của người tổ chức (tùy chọn). */
  message?: string | null;
}): { subject: string; html: string; text: string } {
  const hi = `Chào ${opts.recipientName?.trim() || 'bạn'},`;
  const start = formatEventTime(opts.startsAt, opts.timezone);
  const end = formatEventTime(opts.endsAt, opts.timezone);
  const where = locationText(opts.location);
  const body = `<p style="margin:0 0 16px;font-size:18px">${escapeHtml(hi)}</p>
<p style="margin:0 0 24px">Bạn được mời tham dự <strong>${escapeHtml(opts.title)}</strong>, do <span style="color:#0f6bff">${escapeHtml(opts.hostName)}</span> tổ chức.</p>
${opts.message ? `<div style="margin:0 0 24px">${textToHtml(opts.message)}</div>` : ''}
<p style="margin:0 0 12px;font-size:15px;font-weight:600">Chi tiết sự kiện</p>
${emailDetail('Địa điểm', where)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="50%" valign="top">${emailDetail('Bắt đầu', start)}</td>
<td width="50%" valign="top">${emailDetail('Kết thúc', end)}</td>
</tr></table>
${emailDetail('Múi giờ', opts.timezone)}
<p style="margin:8px 0 0">Hãy cho chúng tôi biết bạn có tham dự không nhé! Rất mong được gặp bạn.</p>
${emailButton(opts.rsvpUrl, 'Phản hồi ngay')}`;
  return {
    subject: `Lời mời tham dự: ${opts.title}`,
    html: emailLayout({
      sellerName: opts.hostName,
      bodyHtml: body,
      footerHtml: '',
    }),
    text: [
      hi,
      '',
      `Bạn được mời tham dự "${opts.title}", do ${opts.hostName} tổ chức.`,
      opts.message ? `\n${opts.message}\n` : '',
      `Địa điểm: ${where}`,
      `Thời gian: ${start} – ${end} (${opts.timezone})`,
      '',
      `Phản hồi tại: ${opts.rsvpUrl}`,
    ].join('\n'),
  };
}

/**
 * Email báo hủy (Figma "Canceled notice email sent to the invitee").
 * Tiêu đề: "[Tên sự kiện] đã bị hủy".
 */
export function eventCancelledEmail(opts: {
  recipientName: string | null;
  hostName: string;
  title: string;
  browseUrl: string;
}): { subject: string; html: string; text: string } {
  const hi = `Chào ${opts.recipientName?.trim() || 'bạn'},`;
  const body = `<p style="margin:0 0 16px;font-size:18px">${escapeHtml(hi)}</p>
<p style="margin:0 0 16px">Chúng tôi xin báo để bạn biết sự kiện <strong>${escapeHtml(opts.title)}</strong> đã bị <strong>hủy</strong> bởi người tổ chức.</p>
<p style="margin:0 0 8px">Bạn có thể vào trang Sự kiện trên Artium để khám phá các sự kiện khác.</p>
${emailButton(opts.browseUrl, 'Xem thêm sự kiện', 'outline')}`;
  return {
    subject: `${opts.title} đã bị hủy`,
    html: emailLayout({
      sellerName: opts.hostName,
      bodyHtml: body,
      footerHtml: '',
    }),
    text: `${hi}\n\nSự kiện "${opts.title}" đã bị hủy bởi người tổ chức.\n\nXem các sự kiện khác: ${opts.browseUrl}`,
  };
}
