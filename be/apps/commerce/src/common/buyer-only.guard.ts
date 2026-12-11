import type { AuthUser } from '@app/common';
import { UserRole } from '@app/common';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UseGuards,
  applyDecorators,
} from '@nestjs/common';

export const BUYER_ONLY_MESSAGE =
  'Chỉ tài khoản nhà sưu tầm mới mua hàng được. Tài khoản nghệ sĩ / quản trị dùng để bán và quản lý.';

/**
 * Tách bạch vai trò: chỉ nhà sưu tầm (collector) được giỏ hàng, đặt hàng, trả hóa đơn.
 * Chạy sau JwtAuthGuard toàn cục nên req.user đã có.
 */
@Injectable()
export class BuyerOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const user = ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (user?.role !== UserRole.Collector)
      throw new ForbiddenException(BUYER_ONLY_MESSAGE);
    return true;
  }
}

/** Gắn lên route / controller chỉ dành cho người mua. */
export const BuyerOnly = () => applyDecorators(UseGuards(BuyerOnlyGuard));
