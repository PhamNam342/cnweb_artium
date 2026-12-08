import type { AuthUser, Page } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
import {
  Body,
  Controller,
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
  MarkPayoutFailedDto,
  MarkPayoutPaidDto,
  PayoutListQueryDto,
  SavePayoutAccountDto,
} from './dto/payout.dto';
import {
  PayoutAccountResponse,
  PayoutResponse,
  PayoutsService,
  PayoutSummary,
} from './payouts.service';

@ApiTags('payouts')
@ApiBearerAuth()
@Controller('payouts')
export class PayoutsController {
  constructor(private readonly service: PayoutsService) {}

  @Roles(UserRole.Seller)
  @Get('account')
  account(
    @CurrentUser() user: AuthUser,
  ): Promise<PayoutAccountResponse | null> {
    return this.service.getAccount(user);
  }

  @Roles(UserRole.Seller)
  @Put('account')
  saveAccount(
    @CurrentUser() user: AuthUser,
    @Body() dto: SavePayoutAccountDto,
  ): Promise<PayoutAccountResponse> {
    return this.service.saveAccount(user, dto);
  }

  /** Số dư: rút được, đang chờ, đang xử lý, đã nhận. */
  @Roles(UserRole.Seller)
  @Get('summary')
  summary(@CurrentUser() user: AuthUser): Promise<PayoutSummary> {
    return this.service.summary(user);
  }

  /** Admin: mọi đợt chi trả; ?status=pending|processing|paid|failed. */
  @Roles(UserRole.Admin)
  @Get('admin')
  listAll(@Query() q: PayoutListQueryDto): Promise<Page<PayoutResponse>> {
    return this.service.listAll(q);
  }

  @Roles(UserRole.Seller)
  @Get()
  listMine(
    @CurrentUser() user: AuthUser,
    @Query() q: PayoutListQueryDto,
  ): Promise<Page<PayoutResponse>> {
    return this.service.listMine(user, q);
  }

  /** Nghệ sĩ rút toàn bộ số tiền rút được. */
  @Roles(UserRole.Seller)
  @Post()
  request(@CurrentUser() user: AuthUser): Promise<PayoutResponse> {
    return this.service.request(user);
  }

  @Roles(UserRole.Admin)
  @Post(':id/processing')
  @HttpCode(200)
  processing(@Param('id', ParseUUIDPipe) id: string): Promise<PayoutResponse> {
    return this.service.markProcessing(id);
  }

  @Roles(UserRole.Admin)
  @Post(':id/paid')
  @HttpCode(200)
  paid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPayoutPaidDto,
  ): Promise<PayoutResponse> {
    return this.service.markPaid(id, dto);
  }

  @Roles(UserRole.Admin)
  @Post(':id/failed')
  @HttpCode(200)
  failed(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPayoutFailedDto,
  ): Promise<PayoutResponse> {
    return this.service.markFailed(id, dto);
  }
}
