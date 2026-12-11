import type { AuthUser } from '@app/common';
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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PreviewSegmentDto,
  SaveSegmentDto,
  SegmentMembersDto,
} from './dto/segment.dto';
import type { SegmentView } from './segments.service';
import { SegmentsService } from './segments.service';

@ApiTags('crm')
@ApiBearerAuth()
@Roles(UserRole.Seller, UserRole.Admin)
@Controller('crm/segments')
export class SegmentsController {
  constructor(private readonly segments: SegmentsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<SegmentView[]> {
    return this.segments.list(user);
  }

  /** Đếm thử số khách khớp điều kiện. */
  @Post('preview')
  @HttpCode(200)
  preview(
    @CurrentUser() user: AuthUser,
    @Body() dto: PreviewSegmentDto,
  ): Promise<{ count: number }> {
    return this.segments.preview(user, dto);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveSegmentDto,
  ): Promise<SegmentView> {
    return this.segments.create(user, dto);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SegmentView> {
    return this.segments.get(user, id);
  }

  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveSegmentDto,
  ): Promise<SegmentView> {
    return this.segments.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.segments.remove(user, id);
  }

  @Post(':id/members')
  @HttpCode(200)
  addMembers(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SegmentMembersDto,
  ): Promise<SegmentView> {
    return this.segments.addMembersFor(user, id, dto);
  }

  @Delete(':id/members/:contactId')
  removeMember(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
  ): Promise<SegmentView> {
    return this.segments.removeMember(user, id, contactId);
  }
}
