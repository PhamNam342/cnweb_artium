import type { AuthUser } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type { SellerSocialStats } from './social-stats.service';
import { SocialStatsService } from './social-stats.service';

export class SocialStatsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number;
}

@ApiTags('social-stats')
@ApiBearerAuth()
@Controller('social-stats')
export class SocialStatsController {
  constructor(private readonly stats: SocialStatsService) {}

  @Roles(UserRole.Seller)
  @Get('me')
  mine(
    @CurrentUser() user: AuthUser,
    @Query() q: SocialStatsQueryDto,
  ): Promise<SellerSocialStats> {
    return this.stats.mine(user.id, q.days);
  }
}
