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
import { InvitesQueryDto, RsvpDto, SendInvitesDto } from './dto/invite.dto';
import {
  EmailPreview,
  EventInvitesService,
  InvitationView,
  InvitesPage,
  InviteView,
  SendInvitesResult,
} from './event-invites.service';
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
  constructor(
    private readonly events: EventsService,
    private readonly invites: EventInvitesService,
  ) {}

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

  /* ---------------- Lời mời: người được mời (link trong email) ---------------- */

  /** Mở lời mời bằng token trong link email (không cần đăng nhập). */
  @Public()
  @Get('invites/:token')
  invitation(@Param('token') token: string): Promise<InvitationView> {
    return this.invites.invitation(token);
  }

  /** Phản hồi lời mời: going (tạo đăng ký) / maybe / not_going. */
  @Public()
  @Post('invites/:token/rsvp')
  @HttpCode(200)
  rsvp(
    @Param('token') token: string,
    @Body() dto: RsvpDto,
  ): Promise<InvitationView> {
    return this.invites.rsvp(token, dto);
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
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EventDetailView> {
    const view = await this.events.cancel(user, id);
    // Email báo hủy cho người được mời / khách đăng ký bằng email (sau khi đã lưu hủy).
    await this.invites.notifyCancelled(id);
    return view;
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
  /* ---------------- Lời mời: người tổ chức ---------------- */

  /** Gửi lời mời qua email (sự kiện đã đăng, chưa kết thúc). Email đã mời => bỏ qua. */
  @Roles(...ORGANIZER)
  @Post(':id/invites')
  @HttpCode(200)
  sendInvites(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendInvitesDto,
  ): Promise<SendInvitesResult> {
    return this.invites.send(user, id, dto);
  }

  /** Danh sách đã mời ("Guest list / invited") + thống kê theo phản hồi. */
  @Roles(...ORGANIZER)
  @Get(':id/invites')
  listInvites(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: InvitesQueryDto,
  ): Promise<InvitesPage> {
    return this.invites.list(user, id, q);
  }

  /** Xem trước email mời. */
  @Roles(...ORGANIZER)
  @Get(':id/invite-preview')
  invitePreview(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<EmailPreview> {
    return this.invites.preview(user, id);
  }

  @Roles(...ORGANIZER)
  @Post(':id/invites/:inviteId/resend')
  @HttpCode(200)
  resendInvite(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
  ): Promise<InviteView> {
    return this.invites.resend(user, id, inviteId);
  }

  @Roles(...ORGANIZER)
  @Delete(':id/invites/:inviteId')
  @HttpCode(204)
  revokeInvite(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
  ): Promise<void> {
    return this.invites.revoke(user, id, inviteId);
  }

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
