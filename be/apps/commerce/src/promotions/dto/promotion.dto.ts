import { PageQueryDto } from '@app/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDate,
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
import { DiscountType } from '../promotion.entities';

const toCode = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

export class CreatePromotionDto {
  @Transform(toCode)
  @IsString()
  @Matches(/^[A-Z0-9_-]{3,32}$/, {
    message: 'Mã gồm 3–32 ký tự: chữ, số, gạch ngang, gạch dưới',
  })
  code!: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @IsIn(Object.values(DiscountType))
  discountType!: DiscountType;

  /** % (1–100) hoặc số tiền VND. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  discountValue!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minOrderAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxDiscountAmount?: number | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  startsAt?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endsAt?: Date | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxUses?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  maxUsesPerUser?: number;
}

/** Sửa mã: bật/tắt, mô tả, hạn, giới hạn lượt. Đổi mức giảm chỉ khi chưa ai dùng. */
export class UpdatePromotionDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @IsOptional()
  @IsIn(Object.values(DiscountType))
  discountType?: DiscountType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  discountValue?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minOrderAmount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxDiscountAmount?: number | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endsAt?: Date | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxUses?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  maxUsesPerUser?: number;
}

export class PromotionListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['active', 'inactive'])
  state?: 'active' | 'inactive';
}

class PreviewLineDto {
  @IsUUID('all')
  artworkId!: string;

  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}

/** Xem trước mã cho giỏ hàng (hoặc các tác phẩm "Mua ngay"). */
export class PreviewPromotionDto {
  @Transform(toCode)
  @IsString()
  @Length(1, 32)
  code!: string;

  @ApiProperty({ required: false, type: [PreviewLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PreviewLineDto)
  items?: PreviewLineDto[];
}
