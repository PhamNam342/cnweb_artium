import type { AuthUser } from '@app/common';
import { CurrentUser, Public, Roles, UserRole } from '@app/common';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  InvitePrivateViewDto,
  PublicViewQueryDto,
  SavePrivateViewDto,
  UnlockPrivateViewDto,
} from './dto/private-view.dto';
import type {
  InviteeView,
  PrivateViewView,
  PublicPrivateView,
} from './private-views.service';
import { PrivateViewsService } from './private-views.service';

@ApiTags('crm')
@ApiBearerAuth()
@Roles(UserRole.Seller, UserRole.Admin)
@Controller('crm/private-views')
export class PrivateViewsController {
  constructor(private readonly views: PrivateViewsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<PrivateViewView[]> {
    return this.views.list(user);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: SavePrivateViewDto,
  ): Promise<PrivateViewView> {
    return this.views.create(user, dto);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PrivateViewView> {
    return this.views.get(user, id);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SavePrivateViewDto,
  ): Promise<PrivateViewView> {
    return this.views.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.views.remove(user, id);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  revoke(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PrivateViewView> {
    return this.views.revoke(user, id);
  }

  @Post(':id/rotate-link')
  @HttpCode(200)
  rotate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PrivateViewView> {
    return this.views.rotate(user, id);
  }

  @Get(':id/invite-preview')
  invitePreview(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ subject: string; html: string }> {
    return this.views.invitePreview(user, id);
  }

  @Get(':id/invitees')
  invitees(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InviteeView[]> {
    return this.views.invitees(user, id);
  }

  @Post(':id/invitees')
  @HttpCode(200)
  invite(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InvitePrivateViewDto,
  ): Promise<{ invited: number; emailed: number; invitees: InviteeView[] }> {
    return this.views.invite(user, id, dto);
  }

  @Delete(':id/invitees/:inviteeId')
  @HttpCode(204)
  async removeInvitee(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('inviteeId', ParseUUIDPipe) inviteeId: string,
  ): Promise<void> {
    await this.views.removeInvitee(user, id, inviteeId);
  }
}

/** Trang xem riêng cho khách (không cần đăng nhập, chỉ cần link). */
@ApiTags('crm')
@Public()
@Controller('crm/pv')
export class PublicPrivateViewController {
  constructor(private readonly views: PrivateViewsService) {}

  @Get(':token')
  open(
    @Param('token') token: string,
    @Query() q: PublicViewQueryDto,
  ): Promise<PublicPrivateView> {
    return this.views.open(token, q.i);
  }

  /** Chống dò mật khẩu: tối đa 10 lần / phút. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/unlock')
  @HttpCode(200)
  unlock(
    @Param('token') token: string,
    @Query() q: PublicViewQueryDto,
    @Body() dto: UnlockPrivateViewDto,
  ): Promise<PublicPrivateView> {
    return this.views.unlock(token, dto, q.i);
  }
}
