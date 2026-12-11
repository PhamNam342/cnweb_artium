import type { AuthUser, Page } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  AdminUserDetail,
  AdminUserItem,
  AuditLogView,
  UserStats,
  VerificationItem,
} from './admin.service';
import { AdminService } from './admin.service';
import {
  AdminUsersQueryDto,
  AuditQueryDto,
  ReviewVerificationDto,
  SetUserRoleDto,
  SetUserStatusDto,
  StatsQueryDto,
  VerificationQueueQueryDto,
} from './dto/admin.dto';

/** Quản trị người dùng — chỉ admin. Gateway: /api/admin/users, /api/admin/sellers, /api/admin/audit-logs. */
@ApiTags('admin')
@ApiBearerAuth()
@Roles(UserRole.Admin)
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('users')
  users(@Query() q: AdminUsersQueryDto): Promise<Page<AdminUserItem>> {
    return this.admin.listUsers(q);
  }

  /** Số liệu người dùng cho trang Tổng quan. */
  @Get('users/stats')
  stats(@Query() q: StatsQueryDto): Promise<UserStats> {
    return this.admin.stats(q.days);
  }

  @Get('users/:id')
  user(@Param('id', ParseUUIDPipe) id: string): Promise<AdminUserDetail> {
    return this.admin.userDetail(id);
  }

  /** Khóa (bắt buộc lý do) / mở khóa tài khoản. */
  @Patch('users/:id/status')
  setStatus(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetUserStatusDto,
  ): Promise<AdminUserDetail> {
    return this.admin.setStatus(admin, id, dto);
  }

  @Patch('users/:id/role')
  setRole(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetUserRoleDto,
  ): Promise<AdminUserDetail> {
    return this.admin.setRole(admin, id, dto);
  }

  /** Hàng chờ xác minh nghệ sĩ (mặc định status=pending, yêu cầu cũ nhất lên trước). */
  @Get('sellers/verifications')
  verifications(
    @Query() q: VerificationQueueQueryDto,
  ): Promise<Page<VerificationItem>> {
    return this.admin.verificationQueue(q);
  }

  @Patch('sellers/:profileId/verification')
  review(
    @CurrentUser() admin: AuthUser,
    @Param('profileId', ParseUUIDPipe) profileId: string,
    @Body() dto: ReviewVerificationDto,
  ): Promise<VerificationItem> {
    return this.admin.reviewVerification(admin, profileId, dto);
  }

  @Get('audit-logs')
  audit(@Query() q: AuditQueryDto): Promise<Page<AuditLogView>> {
    return this.admin.audit(q);
  }
}
