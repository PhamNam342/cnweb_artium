import type { AuthUser } from '@app/common';
import { CurrentUser, Public, Roles, UserRole } from '@app/common';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type {
  PublicSalesStats,
  SellerSalesStats,
} from './seller-stats.service';
import { SellerStatsService } from './seller-stats.service';

export class SellerStatsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number;
}

/** Thống kê bán hàng của nghệ sĩ. Gateway: /api/seller-stats. */
@ApiTags('seller-stats')
@ApiBearerAuth()
@Controller('seller-stats')
export class SellerStatsController {
  constructor(private readonly stats: SellerStatsService) {}

  /** Trang Summary của nghệ sĩ đang đăng nhập. */
  @Roles(UserRole.Seller)
  @Get('me')
  mine(
    @CurrentUser() user: AuthUser,
    @Query() q: SellerStatsQueryDto,
  ): Promise<SellerSalesStats> {
    return this.stats.sellerStats(user.id, q.days);
  }

  /** Khối "Sales Statistics" công khai trên trang nghệ sĩ: giá trung bình / trung vị, 5 lần bán gần nhất. */
  @Public()
  @Get(':sellerId')
  publicStats(
    @Param('sellerId', ParseUUIDPipe) sellerId: string,
  ): Promise<PublicSalesStats> {
    return this.stats.publicStats(sellerId);
  }
}
