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
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ContactStats, ContactView } from './contacts.service';
import { ContactsService } from './contacts.service';
import {
  BulkContactsDto,
  ContactListQueryDto,
  CreateContactDto,
  ImportContactsDto,
  UpdateContactDto,
} from './dto/contact.dto';

@ApiTags('crm')
@ApiBearerAuth()
@Roles(UserRole.Seller, UserRole.Admin)
@Controller('crm/contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  /** Danh bạ: tìm theo tên / email / SĐT, lọc trạng thái / nguồn / nhãn / nhóm; kèm thống kê. */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() q: ContactListQueryDto,
  ): Promise<Page<ContactView> & { stats: ContactStats }> {
    return this.contacts.list(user, q);
  }

  @Get('tags')
  tags(@CurrentUser() user: AuthUser): Promise<string[]> {
    return this.contacts.tags(user);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateContactDto,
  ): Promise<ContactView> {
    return this.contacts.create(user, dto);
  }

  /** Nhập nhiều khách (FE đọc CSV rồi gửi các dòng). */
  @Post('import')
  @HttpCode(200)
  import(
    @CurrentUser() user: AuthUser,
    @Body() dto: ImportContactsDto,
  ): Promise<{ created: number; updated: number }> {
    return this.contacts.import(user, dto);
  }

  /** Thao tác hàng loạt: gắn / gỡ nhãn, xóa. */
  @Post('bulk')
  @HttpCode(200)
  bulk(
    @CurrentUser() user: AuthUser,
    @Body() dto: BulkContactsDto,
  ): Promise<{ affected: number }> {
    return this.contacts.bulk(user, dto);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ContactView> {
    return this.contacts.get(user, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContactDto,
  ): Promise<ContactView> {
    return this.contacts.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.contacts.remove(user, id);
  }
}
