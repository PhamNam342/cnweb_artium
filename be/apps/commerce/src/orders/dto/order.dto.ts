import { PageQueryDto } from '@app/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_LINE_QUANTITY } from '../../cart/dto/cart.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

export class ShippingAddressDto {
  @Transform(trim)
  @IsString()
  @Length(2, 100, { message: 'Họ tên người nhận từ 2 đến 100 ký tự' })
  fullName!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(/[\s.-]/g, '') : value,
  )
  @IsString()
  @Matches(/^(\+84|0)\d{9,10}$/, { message: 'Số điện thoại không hợp lệ' })
  phone!: string;

  @Transform(trim)
  @IsString()
  @Length(3, 255, { message: 'Địa chỉ từ 3 đến 255 ký tự' })
  line1!: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  ward?: string | null;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  district?: string | null;

  @Transform(trim)
  @IsString()
  @Length(2, 100, { message: 'Vui lòng nhập tỉnh / thành phố' })
  province!: string;
}

export class OrderLineDto {
  @IsUUID('all')
  artworkId!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_LINE_QUANTITY)
  quantity!: number;
}

export class CreateOrderDto {
  @IsDefined({ message: 'Thiếu địa chỉ giao hàng' })
  @ValidateNested()
  @Type(() => ShippingAddressDto)
  shippingAddress!: ShippingAddressDto;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500, { message: 'Ghi chú tối đa 500 ký tự' })
  buyerNote?: string | null;

  /** Mã giảm giá (không phân biệt hoa thường). */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim()
      ? value.trim().toUpperCase()
      : undefined,
  )
  @IsString()
  @MaxLength(32)
  promotionCode?: string;

  /** "Mua ngay" (không qua giỏ). Bỏ trống => đặt toàn bộ giỏ hàng. */
  @ApiProperty({ required: false, type: [OrderLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique((l: OrderLineDto) => l.artworkId, {
    message: 'Tác phẩm bị trùng',
  })
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  items?: OrderLineDto[];
}

export class OrderListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['pending_payment', 'paid', 'completed', 'cancelled'])
  status?: 'pending_payment' | 'paid' | 'completed' | 'cancelled';
}
