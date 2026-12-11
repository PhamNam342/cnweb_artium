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
  AdminArtworkView,
  ArtworkAdminStats,
} from '../artworks/artworks.service';
import { ArtworksService } from '../artworks/artworks.service';
import {
  AdminArtworksQueryDto,
  AdminStatsQueryDto,
  ModerateArtworkDto,
} from './admin-artworks.dto';

/** Kiểm duyệt tác phẩm — chỉ admin. Gateway: /api/admin/artworks. */
@ApiTags('admin')
@ApiBearerAuth()
@Roles(UserRole.Admin)
@Controller('admin/artworks')
export class AdminArtworksController {
  constructor(private readonly artworks: ArtworksService) {}

  @Get()
  list(@Query() q: AdminArtworksQueryDto): Promise<Page<AdminArtworkView>> {
    return this.artworks.adminList(q);
  }

  @Get('stats')
  stats(@Query() q: AdminStatsQueryDto): Promise<ArtworkAdminStats> {
    return this.artworks.adminStats(q.days);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<AdminArtworkView> {
    return this.artworks.adminGet(id);
  }

  /** Ẩn (bắt buộc lý do) / hiện lại tác phẩm. */
  @Patch(':id/moderation')
  moderate(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerateArtworkDto,
  ): Promise<AdminArtworkView> {
    return this.artworks.moderate(admin, id, dto);
  }
}
