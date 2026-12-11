import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Header List-Unsubscribe (email marketing). */
  unsubscribeUrl?: string;
  /** Tên hiển thị người gửi, VD "Nguyễn Thị Lan qua Artium". */
  fromName?: string;
}

/**
 * Gửi email qua SMTP (cấu hình SMTP_* chung với identity). Dùng cho CRM và social.
 * Không cấu hình SMTP_HOST => chỉ ghi log (dev / test).
 */
@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter?: Transporter;
  private readonly from: string;

  constructor(config: ConfigService) {
    this.from = config.get<string>(
      'MAIL_FROM',
      'Artium <no-reply@artium.local>',
    );
    const host = config.get<string>('SMTP_HOST', '');
    if (host) {
      const user = config.get<string>('SMTP_USER', '');
      this.transporter = createTransport({
        host,
        port: Number(config.get('SMTP_PORT', 1025)),
        secure: config.get<string>('SMTP_SECURE') === 'true',
        auth: user
          ? { user, pass: config.get<string>('SMTP_PASS', '') }
          : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
  }

  async send(msg: MailMessage): Promise<void> {
    if (!this.transporter) {
      this.logger.log(
        `[MAIL - chưa cấu hình SMTP] tới ${msg.to}: ${msg.subject}`,
      );
      return;
    }
    const address = /<([^>]+)>/.exec(this.from)?.[1] ?? this.from;
    await this.transporter.sendMail({
      from: msg.fromName
        ? `"${msg.fromName.replace(/"/g, '')}" <${address}>`
        : this.from,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      headers: msg.unsubscribeUrl
        ? {
            'List-Unsubscribe': `<${msg.unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          }
        : undefined,
    });
  }

  onModuleDestroy(): void {
    this.transporter?.close();
  }
}
