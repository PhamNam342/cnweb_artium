import { Public } from '@app/common';
import {
  BadRequestException,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { CrmLinks } from '../common/links';
import { escapeHtml } from '../mail/mail-templates';

/** GIF 1x1 trong suốt. */
const PIXEL = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

function page(title: string, message: string, web: string): string {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#f5f5f5;color:#191414">
<div style="max-width:480px;margin:80px auto;background:#fff;border:1px solid #e3e3e3;border-radius:24px;padding:32px;text-align:center">
<h1 style="font-size:22px;margin:0 0 12px">${escapeHtml(title)}</h1>
<p style="margin:0 0 24px;color:#575757;line-height:1.6">${message}</p>
<a href="${escapeHtml(web)}" style="color:#0f6bff;text-decoration:none;font-weight:600">Về Artium</a>
</div></body></html>`;
}

/**
 * Link công khai trong email chiến dịch (đều có chữ ký HMAC, không cần đăng nhập):
 * ảnh theo dõi mở, link click chuyển hướng, trang hủy đăng ký.
 */
@ApiExcludeController()
@Public()
@Controller('crm')
export class TrackingController {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly links: CrmLinks,
  ) {}

  @Get('t/:rid/open.gif')
  @Header('Content-Type', 'image/gif')
  @Header('Cache-Control', 'no-store, max-age=0')
  async open(
    @Param('rid', ParseUUIDPipe) rid: string,
    @Query('s') s?: string,
  ): Promise<Buffer> {
    if (this.links.verify(`open.${rid}`, s, 16)) await this.markOpened(rid);
    return PIXEL;
  }

  @Get('t/:rid/click')
  async click(
    @Param('rid', ParseUUIDPipe) rid: string,
    @Query('u') url: string | undefined,
    @Query('s') s: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    if (
      !url ||
      !this.links.verify(`click.${rid}.${url}`, s, 16) ||
      !/^https?:\/\//i.test(url)
    ) {
      throw new BadRequestException('Link không hợp lệ');
    }
    await this.markOpened(rid);
    await this.ds.query(
      `WITH r AS (
         UPDATE campaign_recipients SET clicked_at = now()
          WHERE id = $1 AND clicked_at IS NULL RETURNING campaign_id)
       UPDATE email_campaigns SET clicked_count = clicked_count + 1
        WHERE id IN (SELECT campaign_id FROM r)`,
      [rid],
    );
    res.redirect(302, url);
  }

  /** Trang xác nhận (GET) — một số trình đọc mail tự mở link, nên chỉ hủy khi bấm nút (POST). */
  @Get('unsubscribe/:contactId')
  @Header('Content-Type', 'text/html; charset=utf-8')
  unsubscribePage(
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Query('s') s?: string,
  ): string {
    if (!this.links.verify(`unsub.${contactId}`, s, 22)) {
      return page(
        'Link không hợp lệ',
        'Link hủy đăng ký không đúng hoặc đã bị sửa.',
        this.links.webOrigin,
      );
    }
    const action = escapeHtml(this.links.unsubscribeUrl(contactId));
    return page(
      'Hủy nhận email',
      `Bạn sẽ không nhận email marketing từ nghệ sĩ này nữa.<br><br>
<form method="post" action="${action}"><button type="submit" style="padding:12px 24px;border-radius:30px;border:0;background:#0f6bff;color:#fff;font-weight:600;cursor:pointer">Xác nhận hủy đăng ký</button></form>`,
      this.links.webOrigin,
    );
  }

  /** Hủy đăng ký (nút trên trang và One-Click của Gmail / Outlook). */
  @Post('unsubscribe/:contactId')
  @HttpCode(200)
  @Header('Content-Type', 'text/html; charset=utf-8')
  async unsubscribe(
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Query('s') s?: string,
  ): Promise<string> {
    if (!this.links.verify(`unsub.${contactId}`, s, 22)) {
      throw new BadRequestException('Link không hợp lệ');
    }
    await this.ds.query(
      `UPDATE contacts SET status = 'unsubscribed', updated_at = now() WHERE id = $1 AND status = 'active'`,
      [contactId],
    );
    return page(
      'Đã hủy đăng ký',
      'Bạn sẽ không nhận email marketing từ nghệ sĩ này nữa.',
      this.links.webOrigin,
    );
  }

  /** Lần mở đầu tiên của mỗi người nhận mới được tính (1 câu lệnh => không đếm trùng khi gọi song song). */
  private async markOpened(rid: string): Promise<void> {
    await this.ds.query(
      `WITH r AS (
         UPDATE campaign_recipients SET opened_at = now()
          WHERE id = $1 AND opened_at IS NULL RETURNING campaign_id)
       UPDATE email_campaigns SET opened_count = opened_count + 1
        WHERE id IN (SELECT campaign_id FROM r)`,
      [rid],
    );
  }
}
