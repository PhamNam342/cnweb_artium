import { describe, expect, it } from 'vitest';
import { classifyFile, expiryLabel, formatDuration } from './moment-media';

const file = (name: string, type: string, size = 1000) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

describe('moment-media', () => {
  it('nhận ảnh và video hợp lệ', () => {
    expect(classifyFile(file('a.jpg', 'image/jpeg'))).toEqual({ type: 'image' });
    expect(classifyFile(file('a.heic', ''))).toEqual({ type: 'image' });
    expect(classifyFile(file('a.mov', 'video/quicktime'))).toEqual({ type: 'video' });
    expect(classifyFile(file('a.webm', 'video/webm'))).toEqual({ type: 'video' });
  });

  it('từ chối loại tệp lạ và tệp quá lớn', () => {
    expect(classifyFile(file('a.pdf', 'application/pdf')).error).toMatch(/Chỉ nhận ảnh/);
    expect(classifyFile(file('a.avi', 'video/x-msvideo')).error).toBe(
      'Video phải là MP4, MOV hoặc WEBM',
    );
    expect(classifyFile(file('a.png', 'image/png', 11 * 1024 * 1024)).error).toBe(
      'Ảnh tối đa 10 MB',
    );
    expect(classifyFile(file('a.mp4', 'video/mp4', 101 * 1024 * 1024)).error).toBe(
      'Video tối đa 100 MB',
    );
  });

  it('định dạng thời lượng và hạn hiển thị', () => {
    expect(formatDuration(45)).toBe('0:45');
    expect(formatDuration(61.4)).toBe('1:01');
    const now = Date.parse('2026-11-28T12:00:00Z');
    expect(expiryLabel('2026-11-29T10:00:00Z', now)).toBe('Còn 22 giờ');
    expect(expiryLabel('2026-11-28T12:15:00Z', now)).toBe('Còn 15 phút');
    expect(expiryLabel('2026-11-28T09:00:00Z', now)).toBe('Hết hạn 3 giờ trước');
    expect(expiryLabel('2026-11-20T09:00:00Z', now)).toMatch(/^Hết hạn ngày 20\/11$/);
  });
});
