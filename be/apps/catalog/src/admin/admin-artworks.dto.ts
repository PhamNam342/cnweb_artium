import { PageQueryDto } from '@app/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ArtworkStatus } from '../artworks/entities/artwork.enums';

const trimToUndef = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? undefined : t;
};

export class AdminArtworksQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Tìm theo tên tác phẩm / nghệ sĩ' })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ArtworkStatus })
  @IsOptional()
  @IsEnum(ArtworkStatus)
  status?: ArtworkStatus;

  /** visible = đang công khai, hidden = bị quản trị viên ẩn. */
  @ApiPropertyOptional({ enum: ['visible', 'hidden'] })
  @IsOptional()
  @IsIn(['visible', 'hidden'])
  moderation?: 'visible' | 'hidden';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  sellerId?: string;
}

export class ModerateArtworkDto {
  @ApiProperty({ description: 'true = ẩn, false = hiện lại' })
  @IsBoolean()
  hidden!: boolean;

  /** Bắt buộc khi ẩn — người bán sẽ thấy. */
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MinLength(3, { message: 'Lý do tối thiểu 3 ký tự' })
  @MaxLength(500)
  reason?: string;
}

export class AdminStatsQueryDto {
  @ApiPropertyOptional({ minimum: 7, maximum: 90, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number;
}
