import type { AuthUser } from '@app/common';
import { CurrentUser } from '@app/common';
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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BuyerOnly } from '../common/buyer-only.guard';
import type { CartResponse } from './cart.service';
import { CartService } from './cart.service';
import { AddCartItemDto, UpdateCartItemDto } from './dto/cart.dto';

@ApiTags('cart')
@ApiBearerAuth()
@BuyerOnly()
@Controller('cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  /** Giỏ hàng nhóm theo nghệ sĩ, kèm lý do dòng nào không mua được. */
  @Get()
  get(@CurrentUser() user: AuthUser): Promise<CartResponse> {
    return this.cart.get(user);
  }

  @Post('items')
  add(
    @CurrentUser() user: AuthUser,
    @Body() dto: AddCartItemDto,
  ): Promise<CartResponse> {
    return this.cart.add(user, dto.artworkId, dto.quantity ?? 1);
  }

  @Patch('items/:artworkId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @Body() dto: UpdateCartItemDto,
  ): Promise<CartResponse> {
    return this.cart.setQuantity(user, artworkId, dto.quantity);
  }

  @Delete('items/:artworkId')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
  ): Promise<CartResponse> {
    return this.cart.remove(user, artworkId);
  }

  @Delete()
  @HttpCode(204)
  async clear(@CurrentUser() user: AuthUser): Promise<void> {
    await this.cart.clear(user);
  }
}
