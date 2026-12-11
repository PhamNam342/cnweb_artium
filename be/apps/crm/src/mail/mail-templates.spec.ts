import { htmlToText, textToHtml, trackLinks } from './mail-templates';

describe('mail-templates', () => {
  it('chữ → HTML: escape, tách đoạn, xuống dòng, tự gắn link', () => {
    const html = textToHtml(
      'Chào <b>bạn</b>\ndòng 2\n\nXem https://a.vn/x?y=1&z=2.',
    );
    expect(html).toContain('&lt;b&gt;bạn&lt;/b&gt;<br>');
    expect(html).toContain('href="https://a.vn/x?y=1&amp;z=2"');
    expect(html.match(/<p /g)).toHaveLength(2);
  });

  it('HTML → chữ → HTML giữ nguyên (nhân bản chiến dịch không làm hỏng nội dung)', () => {
    const text = 'Chào bạn,\n\nXem tại: https://artium.vn/lan?a=1&b=2\nCảm ơn!';
    expect(htmlToText(textToHtml(text))).toBe(text);
    expect(textToHtml(htmlToText(textToHtml(text)))).toBe(textToHtml(text));
  });

  it('bọc link theo dõi, giữ nguyên chữ hiển thị', () => {
    const html = trackLinks(
      textToHtml('https://a.vn'),
      (u) => `https://t/${encodeURIComponent(u)}`,
    );
    expect(html).toContain('href="https://t/https%3A%2F%2Fa.vn"');
    expect(html).toContain('>https://a.vn</a>');
  });
});
