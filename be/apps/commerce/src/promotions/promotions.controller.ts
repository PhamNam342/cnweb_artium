import type { AuthUser, Page } from '@app/common';
import { CurrentUser, Roles, UserRole } from '@app/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BuyerOnly } from '../common/buyer-only.guard';
import {
  CreatePromotionDto,
  PreviewPromotionDto,
  PromotionListQueryDto,
  UpdatePromotionDto,
} from './dto/promotion.dto';
import {
  PromotionPreview,
  PromotionResponse,
  PromotionsService,
} from './promotions.service';

@ApiTags('promotions')
@ApiBearerAuth()
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly service: PromotionsService) {}

  /** Người mua xem trước số tiền giảm cho giỏ hàng (hoặc items "Mua ngay"). */
  @BuyerOnly()
  @Post('preview')
  @HttpCode(200)
  preview(
    @CurrentUser() user: AuthUser,
    @Body() dto: PreviewPromotionDto,
  ): Promise<PromotionPreview> {
    return this.service.preview(user, dto);
  }

  /** Nghệ sĩ: mã của mình. Admin: mã của sàn. */
  @Roles(UserRole.Seller, UserRole.Admin)
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() q: PromotionListQueryDto,
  ): Promise<Page<PromotionResponse>> {
    return this.service.list(user, q);
  }

  @Roles(UserRole.Seller, UserRole.Admin)
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePromotionDto,
  ): Promise<PromotionResponse> {
    return this.service.create(user, dto);
  }

  @Roles(UserRole.Seller, UserRole.Admin)
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePromotionDto,
  ): Promise<PromotionResponse> {
    return this.service.update(user, id, dto);
  }
}
