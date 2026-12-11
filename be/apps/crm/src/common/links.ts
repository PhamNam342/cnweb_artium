import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Ký / kiểm tra các link CRM bằng HMAC-SHA256 (khóa CRM_LINK_SECRET):
 * - token private view: HMAC(`pv.<id>.<version>`), DB chỉ lưu sha256(token)
 * - link theo dõi mở / click và link hủy đăng ký trong email: chữ ký ngắn để không giả mạo được.
 */
@Injectable()
export class CrmLinks {
  private readonly secret: string;
  readonly webOrigin: string;
  readonly apiOrigin: string;

  constructor(config: ConfigService) {
    this.secret = config.get<string>(
      'CRM_LINK_SECRET',
      'dev-crm-link-secret-change-me',
    );
    this.webOrigin = config
      .get<string>('WEB_ORIGIN', 'http://localhost:5173')
      .replace(/\/$/, '');
    this.apiOrigin = config
      .get<string>('PUBLIC_API_ORIGIN', 'http://localhost:3000')
      .replace(/\/$/, '');
  }

  sign(data: string, length = 32): string {
    return createHmac('sha256', this.secret)
      .update(data)
      .digest('base64url')
      .slice(0, length);
  }

  verify(data: string, signature: string | undefined, length = 32): boolean {
    if (!signature) return false;
    const expected = Buffer.from(this.sign(data, length));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  static sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  /* Private view */
  privateViewToken(id: string, version: number): string {
    return this.sign(`pv.${id}.${version}`, 43);
  }
  privateViewUrl(id: string, version: number, inviteeId?: string): string {
    const base = `${this.webOrigin}/pv/${this.privateViewToken(id, version)}`;
    return inviteeId ? `${base}?i=${inviteeId}` : base;
  }

  /* Email */
  openPixelUrl(recipientId: string): string {
    return `${this.apiOrigin}/api/crm/t/${recipientId}/open.gif?s=${this.sign(`open.${recipientId}`, 16)}`;
  }
  clickUrl(recipientId: string, target: string): string {
    const s = this.sign(`click.${recipientId}.${target}`, 16);
    return `${this.apiOrigin}/api/crm/t/${recipientId}/click?u=${encodeURIComponent(target)}&s=${s}`;
  }
  unsubscribeUrl(contactId: string): string {
    return `${this.apiOrigin}/api/crm/unsubscribe/${contactId}?s=${this.sign(`unsub.${contactId}`, 22)}`;
  }
}
