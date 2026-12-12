import type { AuthUser } from '@app/common';
import type { Page } from '@app/common';
import { CurrentUser, PageQueryDto, Public } from '@app/common';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CreateMomentDto,
  MomentFeedQueryDto,
  MomentUploadTicketDto,
  MyMomentsQueryDto,
} from './dto/moment.dto';
import type { MomentResponse } from './moment.mapper';
import type { MomentUploadTicket } from './moments.service';
import { MomentsService } from './moments.service';

@ApiTags('moments')
@ApiBearerAuth()
@Controller('moments')
export class MomentsController {
  constructor(private readonly moments: MomentsService) {}

  /**
   * Bước 1: cấp vé upload 1 file (ảnh hoặc video) thẳng lên Cloudinary.
   * FE gửi multipart tới uploadUrl với: file, api_key, timestamp, signature, public_id, allowed_formats.
   */
  @Post('upload-ticket')
  @HttpCode(200)
  uploadTicket(
    @CurrentUser() user: AuthUser,
    @Body() dto: MomentUploadTicketDto,
  ): MomentUploadTicket {
    return this.moments.uploadTicket(user, dto.mediaType);
  }

  /** Bước 2: đăng moment với kết quả upload Cloudinary trả về. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateMomentDto,
  ): Promise<MomentResponse> {
    return this.moments.create(user, dto);
  }

  /** Moment của tôi: ?status=active (mặc định) | expired. Đặt trước ':id' (issue 05). */
  @Get('me')
  listMine(
    @CurrentUser() user: AuthUser,
    @Query() q: MyMomentsQueryDto,
  ): Promise<Page<MomentResponse>> {
    return this.moments.listMine(user, q);
  }

  /** Feed công khai: ?scope=all (mặc định, khách xem được) | following (cần đăng nhập). */
  @Public()
  @Get('feed')
  feed(
    @Query() q: MomentFeedQueryDto,
    @CurrentUser() user?: AuthUser,
  ): Promise<Page<MomentResponse>> {
    return this.moments.feed(q, user);
  }

  /** Moment còn hạn của một người — hiện trên trang nghệ sĩ. */
  @Public()
  @Get('user/:userId')
  listByUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() q: PageQueryDto,
    @CurrentUser() user?: AuthUser,
  ): Promise<Page<MomentResponse>> {
    return this.moments.listByUser(userId, q, user);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.moments.remove(user, id);
  }
}
