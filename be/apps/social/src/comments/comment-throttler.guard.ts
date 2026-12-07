import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Giới hạn theo người dùng (đã đăng nhập) thay vì theo IP. Chạy sau JwtAuthGuard toàn cục. */
@Injectable()
export class CommentThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, unknown>): Promise<string> {
    const user = req.user as { id?: string } | undefined;
    const ip = typeof req.ip === 'string' ? req.ip : 'anonymous';
    return Promise.resolve(user?.id ?? ip);
  }
}
