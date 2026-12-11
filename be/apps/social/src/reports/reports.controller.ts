import type { AuthUser, Page } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AdminReportsQueryDto,
  CreateReportDto,
  ModerateEventDto,
  ResolveReportsDto,
  SocialStatsQueryDto,
} from './dto/report.dto';
import { ReportTargetType } from './report.entity';
import type {
  ReportGroupView,
  ReportStats,
  ReportTargetPreview,
  ReportView,
} from './reports.service';
import { ReportsService } from './reports.service';

/** Người dùng báo cáo nội dung vi phạm. Gateway: /api/reports. */
@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Báo cáo trùng (đang mở) => trả lại báo cáo cũ, duplicate = true. */
  @Post()
  @HttpCode(200)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateReportDto) {
    return this.reports.create(user, dto);
  }
}

/** Kiểm duyệt cộng đồng — chỉ admin. Gateway: /api/admin/reports, /api/admin/content. */
@ApiTags('admin')
@ApiBearerAuth()
@Roles(UserRole.Admin)
@Controller('admin')
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Báo cáo gộp theo đối tượng. */
  @Get('reports')
  list(@Query() q: AdminReportsQueryDto): Promise<Page<ReportGroupView>> {
    return this.reports.groups(q);
  }

  @Get('reports/stats')
  stats(@Query() q: SocialStatsQueryDto): Promise<ReportStats> {
    return this.reports.stats(q.days);
  }

  @Get('reports/:targetType/:targetId')
  forTarget(
    @Param('targetType', new ParseEnumPipe(ReportTargetType))
    targetType: ReportTargetType,
    @Param('targetId', ParseUUIDPipe) targetId: string,
  ): Promise<{ target: ReportTargetPreview; reports: ReportView[] }> {
    return this.reports.forTarget(targetType, targetId);
  }

  /** Xử lý mọi báo cáo đang mở của một đối tượng. */
  @Post('reports/resolve')
  @HttpCode(200)
  resolve(
    @CurrentUser() admin: AuthUser,
    @Body() dto: ResolveReportsDto,
  ): Promise<{ resolved: number }> {
    return this.reports.resolve(admin, dto);
  }

  /** Ẩn (bắt buộc lý do) / hiện lại sự kiện. */
  @Patch('content/events/:id')
  moderateEvent(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerateEventDto,
  ) {
    return this.reports.moderateEvent(id, dto);
  }
}
