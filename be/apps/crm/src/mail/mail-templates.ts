/** Escape dữ liệu người dùng trước khi chèn vào HTML email. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/**
 * Nội dung chữ (người dùng gõ) → HTML an toàn: escape, đoạn cách nhau bằng dòng trống,
 * xuống dòng => <br>, URL => thẻ <a>. Không nhận HTML thô.
 */
export function textToHtml(text: string): string {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((para) => {
      const html = escapeHtml(para).replace(URL_RE, (url) => {
        const href = url.replace(/&amp;/g, '&');
        return `<a href="${escapeHtml(href)}" style="color:#0f6bff">${url}</a>`;
      });
      return `<p style="margin:0 0 16px;line-height:1.6">${html.replace(/\n/g, '<br>')}</p>`;
    })
    .join('');
}

/** HTML → chữ thường (bản text/plain của email). */
export function htmlToText(html: string): string {
  return (
    html
      // Link tự gắn (chữ = địa chỉ) => chỉ giữ địa chỉ; link có chữ riêng => "chữ (địa chỉ)"
      .replace(
        /<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g,
        (_m, href: string, text: string) =>
          text === href ? href : `${text} (${href})`,
      )
      .replace(/<br\s*\/?>/g, '\n')
      .replace(/<\/p>/g, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim()
  );
}

/** Bọc mọi link trong HTML bằng link theo dõi click. */
export function trackLinks(
  html: string,
  wrap: (url: string) => string,
): string {
  return html.replace(/href="([^"]+)"/g, (_m, href: string) => {
    const url = href.replace(/&amp;/g, '&');
    return `href="${escapeHtml(wrap(url))}"`;
  });
}

/**
 * Khung email chung, theo mẫu Figma "Invite email" / "Email Design": nền xanh xám, thẻ trắng 700px,
 * logo chữ giữa, nội dung 14px, nút xanh bo tròn giữa, đường kẻ, chân trang chữ nhỏ căn giữa.
 */
export function emailLayout(opts: {
  sellerName: string;
  bodyHtml: string;
  footerHtml: string;
  pixelUrl?: string;
}): string {
  const year = new Date().getFullYear();
  return `<!doctype html><html lang="vi"><body style="margin:0;background:#d3dae6;font-family:Inter,Arial,Helvetica,sans-serif;color:#191414">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:40px 12px"><tr><td align="center">
<table role="presentation" width="700" cellpadding="0" cellspacing="0" style="max-width:700px;width:100%;background:#ffffff">
<tr><td align="center" style="padding:48px 40px 24px;font-size:30px;font-weight:800;letter-spacing:2px;color:#191414">ARTIUM</td></tr>
<tr><td style="padding:8px 64px 24px;font-size:14px;line-height:1.6">${opts.bodyHtml}</td></tr>
<tr><td style="padding:0 40px"><div style="border-top:1px solid #e3e3e3"></div></td></tr>
<tr><td align="center" style="padding:24px 64px 8px;font-size:12px;line-height:1.6;color:#191414">${opts.footerHtml}</td></tr>
<tr><td align="center" style="padding:8px 64px 40px;font-size:12px;line-height:1.8;color:#191414">Copyright © ${year} ARTIUM, All rights reserved.<br>Email gửi thay mặt ${escapeHtml(opts.sellerName)} qua Artium.</td></tr>
</table></td></tr></table>${opts.pixelUrl ? `<img src="${escapeHtml(opts.pixelUrl)}" width="1" height="1" alt="" style="display:block;border:0">` : ''}
</body></html>`;
}

/** Nút hành động giữa email (Figma "RSVP Now": xanh #0f6bff, bo tròn). */
export function emailButton(url: string, label: string): string {
  return `<p style="margin:32px 0 8px;text-align:center"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 20px;border-radius:30px;background:#0f6bff;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500">${escapeHtml(label)}</a></p>`;
}

/** Một mục "Chi tiết" (Figma "Event Details": nhãn chữ hoa xám 11px, giá trị 14px). */
function detail(label: string, value: string): string {
  return `<p style="margin:0 0 4px;font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#767676">${escapeHtml(label)}</p><p style="margin:0 0 16px;font-size:14px">${escapeHtml(value)}</p>`;
}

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
${exp ? detail('Mở đến', exp) : detail('Thời hạn', 'Không giới hạn')}
${detail('Mật khẩu', opts.hasPassword ? 'Có — nghệ sĩ sẽ gửi riêng cho bạn' : 'Không cần')}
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
