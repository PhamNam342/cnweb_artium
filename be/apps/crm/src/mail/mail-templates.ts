import {
  emailButton,
  emailDetail,
  emailLayout,
  escapeHtml,
  textToHtml,
} from '@app/mail';

export {
  emailButton,
  emailLayout,
  escapeHtml,
  htmlToText,
  textToHtml,
  trackLinks,
} from '@app/mail';

/** Email mời xem private view (theo Figma "Invitation email sent to the invitee"). */
export function privateViewInvite(opts: {
  sellerName: string;
  title: string;
  description: string | null;
  url: string;
  expiresAt: Date | null;
  hasPassword: boolean;
  /** Tên người nhận ("Chào {tên},"); không có thì "Chào bạn,". */
  recipientName?: string | null;
}): { subject: string; html: string; text: string } {
  const exp = opts.expiresAt
    ? opts.expiresAt.toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : null;
  const hi = `Chào ${opts.recipientName?.trim() || 'bạn'},`;
  const body = `<p style="margin:0 0 16px;font-size:18px">${escapeHtml(hi)}</p>
<p style="margin:0 0 24px">Bạn được mời xem riêng <strong>${escapeHtml(opts.title)}</strong> của <span style="color:#0f6bff">${escapeHtml(opts.sellerName)}</span>.</p>
${opts.description ? `<div style="margin:0 0 24px">${textToHtml(opts.description)}</div>` : ''}
<p style="margin:0 0 12px;font-size:15px;font-weight:600">Chi tiết</p>
${exp ? emailDetail('Mở đến', exp) : emailDetail('Thời hạn', 'Không giới hạn')}
${emailDetail('Mật khẩu', opts.hasPassword ? 'Có — nghệ sĩ sẽ gửi riêng cho bạn' : 'Không cần')}
<p style="margin:8px 0 0">Link này chỉ dành cho bạn, vui lòng không chia sẻ.</p>
${emailButton(opts.url, 'Xem bộ sưu tập')}`;
  const html = emailLayout({
    sellerName: opts.sellerName,
    bodyHtml: body,
    footerHtml: '',
  });
  return {
    subject: `Lời mời xem riêng: ${opts.title}`,
    html,
    text: `${hi}\n\nBạn được mời xem riêng "${opts.title}" của ${opts.sellerName} trên Artium.\n\n${opts.description ?? ''}\n\nXem tại: ${opts.url}${opts.hasPassword ? '\nBộ sưu tập có mật khẩu — người gửi sẽ cung cấp riêng.' : ''}${exp ? `\nMở đến: ${exp}` : ''}`,
  };
}
