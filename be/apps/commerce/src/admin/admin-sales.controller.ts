import { Roles, UserRole } from '@app/common';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type { SalesStats } from './admin-sales.service';
import { AdminSalesService } from './admin-sales.service';

export class SalesStatsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number;
}

/** Số liệu bán hàng toàn sàn — chỉ admin. Gateway: /api/admin/sales. */
@ApiTags('admin')
@ApiBearerAuth()
@Roles(UserRole.Admin)
@Controller('admin/sales')
export class AdminSalesController {
  constructor(private readonly sales: AdminSalesService) {}

  @Get('stats')
  stats(@Query() q: SalesStatsQueryDto): Promise<SalesStats> {
    return this.sales.stats(q.days);
  }
}
