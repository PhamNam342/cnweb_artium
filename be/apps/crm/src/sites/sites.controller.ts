import type { AuthUser } from '@app/common';
import { CurrentUser, Public, Roles, UserRole } from '@app/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SaveSiteDto, SubscribeDto } from './dto/site.dto';
import type { MySiteView, PublicSiteView } from './sites.service';
import { SitesService } from './sites.service';

/** Nghệ sĩ cấu hình trang portfolio. Gateway: /api/crm/site. */
@ApiTags('crm')
@ApiBearerAuth()
@Roles(UserRole.Seller)
@Controller('crm/site')
export class MySiteController {
  constructor(private readonly sites: SitesService) {}

  @Get()
  mine(@CurrentUser() user: AuthUser): Promise<MySiteView> {
    return this.sites.mine(user);
  }

  @Put()
  save(
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveSiteDto,
  ): Promise<MySiteView> {
    return this.sites.save(user, dto);
  }
}

/** Trang portfolio công khai + đăng ký bản tin. Gateway: /api/crm/sites/:slug. */
@ApiTags('crm')
@Public()
@Controller('crm/sites')
export class PublicSiteController {
  constructor(private readonly sites: SitesService) {}

  @Get(':slug')
  get(@Param('slug') slug: string): Promise<PublicSiteView> {
    return this.sites.publicSite(slug);
  }

  /** Chống spam: tối đa 5 lần / phút mỗi IP. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(':slug/subscribe')
  @HttpCode(200)
  subscribe(
    @Param('slug') slug: string,
    @Body() dto: SubscribeDto,
  ): Promise<{ ok: true }> {
    return this.sites.subscribe(slug, dto);
  }
}
