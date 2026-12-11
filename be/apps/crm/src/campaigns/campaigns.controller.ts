import type { AuthUser, Page } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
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
import { CampaignStatus } from './campaign.entity';
import type { CampaignView, RecipientView } from './campaigns.service';
import { CampaignsService } from './campaigns.service';
import {
  AudienceQueryDto,
  CampaignListQueryDto,
  RecipientListQueryDto,
  SaveCampaignDto,
  ScheduleCampaignDto,
} from './dto/campaign.dto';

@ApiTags('crm')
@ApiBearerAuth()
@Roles(UserRole.Seller, UserRole.Admin)
@Controller('crm/campaigns')
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() q: CampaignListQueryDto,
  ): Promise<Page<CampaignView> & { counts: Record<CampaignStatus, number> }> {
    return this.campaigns.list(user, q);
  }

  /** Số người sẽ nhận với các nhóm đã chọn (không chọn = tất cả khách đang nhận email). */
  @Get('audience')
  audience(
    @CurrentUser() user: AuthUser,
    @Query() q: AudienceQueryDto,
  ): Promise<{ count: number }> {
    return this.campaigns.audience(user, q.segmentIds ?? []);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveCampaignDto,
  ): Promise<CampaignView> {
    return this.campaigns.create(user, dto);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CampaignView> {
    return this.campaigns.get(user, id);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveCampaignDto,
  ): Promise<CampaignView> {
    return this.campaigns.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.campaigns.remove(user, id);
  }

  @Post(':id/duplicate')
  duplicate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CampaignView> {
    return this.campaigns.duplicate(user, id);
  }

  @Post(':id/send-test')
  @HttpCode(200)
  sendTest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ to: string }> {
    return this.campaigns.sendTest(user, id);
  }

  /** Gửi ngay (bỏ trống scheduledAt) hoặc hẹn giờ. */
  @Post(':id/schedule')
  @HttpCode(200)
  schedule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScheduleCampaignDto,
  ): Promise<CampaignView> {
    return this.campaigns.schedule(user, id, dto);
  }

  @Post(':id/unschedule')
  @HttpCode(200)
  unschedule(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CampaignView> {
    return this.campaigns.unschedule(user, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CampaignView> {
    return this.campaigns.cancel(user, id);
  }

  @Get(':id/recipients')
  recipients(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: RecipientListQueryDto,
  ): Promise<Page<RecipientView>> {
    return this.campaigns.recipients(user, id, q);
  }
}
