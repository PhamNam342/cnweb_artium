import { PageQueryDto } from '@app/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

export class InvoiceItemDto {
  /** Tác phẩm của chính nghệ sĩ (bỏ trống nếu là dịch vụ / commission). */
  @IsOptional()
  @IsUUID('all')
  artworkId?: string | null;

  @Transform(trim)
  @IsString()
  @Length(1, 500, { message: 'Mô tả dòng hàng từ 1 đến 500 ký tự' })
  description!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000_000_000)
  unitPrice!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}

export class SaveInvoiceDto {
  @Transform(trim)
  @IsString()
  @Length(2, 255, { message: 'Tên khách từ 2 đến 255 ký tự' })
  customerName!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Email khách không hợp lệ' })
  @MaxLength(320)
  customerEmail!: string;

  @ApiProperty({ type: [InvoiceItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Hóa đơn cần ít nhất 1 dòng' })
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => InvoiceItemDto)
  items!: InvoiceItemDto[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  dueAt?: Date | null;
}

export class InvoiceListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['draft', 'sent', 'paid', 'cancelled'])
  status?: 'draft' | 'sent' | 'paid' | 'cancelled';

  /** Tìm theo số hóa đơn, tên hoặc email khách (không phân biệt hoa thường). */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsString()
  @MaxLength(100)
  q?: string;
}
