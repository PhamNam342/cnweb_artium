import type { AuthUser, Page } from '@app/common';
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
import {
  EventListQueryDto,
  MyEventsQueryDto,
  MyRegistrationsQueryDto,
  RegisterDto,
  RegistrationsQueryDto,
  SaveEventDto,
  SetEventArtworksDto,
} from './dto/event.dto';
import type { EventStatus } from './entities/event.entity';
import type {
  EventDetailView,
  EventSummaryView,
  EventUploadTicket,
  MyRegistrationItem,
  RegistrationStats,
  RegistrationView,
} from './events.service';
import { EventsService } from './events.service';

const ORGANIZER = [UserRole.Seller, UserRole.Admin];

@ApiTags('events')
@ApiBearerAuth()
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  /** Sự kiện công khai đã đăng: ?when=upcoming (mặc định) | past, lọc type / organizerId / q. */
  @Public()
  @Get()
  list(@Query() q: EventListQueryDto): Promise<Page<EventSummaryView>> {
    return this.events.list(q);
  }

  /** Sự kiện tôi tổ chức (mọi trạng thái) + số lượng theo trạng thái. */
  @Roles(...ORGANIZER)
  @Get('mine')
  listMine(
    @CurrentUser() user: AuthUser,
    @Query() q: MyEventsQueryDto,
  ): Promise<Page<EventSummaryView> & { counts: Record<EventStatus, number> }> {
    return this.events.listMine(user, q);
  }

  /** Sự kiện tôi đã đăng ký (gồm cả đang chờ chỗ). */
  @Get('registrations/me')
  myRegistrations(
    @CurrentUser() user: AuthUser,
    @Query() q: MyRegistrationsQueryDto,
  ): Promise<Page<MyRegistrationItem>> {
    return this.events.myRegistrations(user, q);
  }

  /** Vé upload ảnh bìa thẳng lên Cloudinary. */
  @Roles(...ORGANIZER)
  @Post('upload-ticket')
  @HttpCode(200)
  uploadTicket(@CurrentUser() user: AuthUser): EventUploadTicket {
    return this.events.uploadTicket(user);
  }

  @Roles(...ORGANIZER)
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: SaveEventDto,
  ): Promise<EventDetailView> {
    return this.events.create(user, dto);
  }

  @Public()
  @Get(':id')
  detail(
    @CurrentUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EventDetailView> {
    return this.events.detail(id, user);
  }

  @Roles(...ORGANIZER)
  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveEventDto,
  ): Promise<EventDetailView> {
    return this.events.update(user, id, dto);
  }

  @Roles(...ORGANIZER)
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.events.remove(user, id);
  }

  @Roles(...ORGANIZER)
  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EventDetailView> {
    return this.events.publish(user, id);
  }

  @Roles(...ORGANIZER)
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EventDetailView> {
    return this.events.cancel(user, id);
  }

  @Roles(...ORGANIZER)
  @Put(':id/artworks')
  setArtworks(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetEventArtworksDto,
  ): Promise<EventDetailView> {
    return this.events.setArtworks(user, id, dto);
  }

  /** Danh sách đăng ký (chỉ người tổ chức) + thống kê. */
  @Roles(...ORGANIZER)
  @Get(':id/registrations')
  registrations(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: RegistrationsQueryDto,
  ): Promise<Page<RegistrationView> & { stats: RegistrationStats }> {
    return this.events.registrations(user, id, q);
  }

  @Post(':id/register')
  @HttpCode(200)
  register(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterDto,
  ): Promise<EventDetailView> {
    return this.events.register(user, id, dto);
  }

  @Delete(':id/register')
  unregister(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EventDetailView> {
    return this.events.unregister(user, id);
  }
}
