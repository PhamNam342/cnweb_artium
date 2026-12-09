import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Rate limit được tính theo tài khoản đã đăng nhập, không theo IP dùng chung. */
@Injectable()
export class MessageThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, unknown>): Promise<string> {
    const user = req.user as { id?: string } | undefined;
    const ip = typeof req.ip === 'string' ? req.ip : 'anonymous';
    return Promise.resolve(user?.id ?? ip);
  }
}
