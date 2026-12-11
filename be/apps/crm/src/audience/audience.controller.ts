import type { AuthUser } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolveAudienceDto } from './audience.dto';
import type { AudienceRecipient } from './audience.service';
import { AudienceService } from './audience.service';

@ApiTags('crm')
@ApiBearerAuth()
@Roles(UserRole.Seller, UserRole.Admin)
@Controller('crm/audience')
export class AudienceController {
  constructor(private readonly audience: AudienceService) {}

  /** Khách / nhóm / tất cả khách => danh sách email người nhận (VD để mời vào sự kiện). */
  @Post('resolve')
  @HttpCode(200)
  resolve(
    @CurrentUser() user: AuthUser,
    @Body() dto: ResolveAudienceDto,
  ): Promise<{ recipients: AudienceRecipient[]; total: number }> {
    return this.audience.resolve(user, dto);
  }
}
