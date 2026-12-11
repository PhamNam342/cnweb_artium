import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { SiteTemplate } from '../portfolio-site.entity';

const trimOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

/** Lưu cấu hình trang portfolio (PUT toàn bộ). */
export class SaveSiteDto {
  @IsBoolean()
  isPublished!: boolean;

  @ApiPropertyOptional({ enum: SiteTemplate })
  @IsIn(Object.values(SiteTemplate))
  template!: SiteTemplate;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @Matches(/^#[0-9a-f]{6}$/, { message: 'Màu nhấn phải dạng #rrggbb' })
  accentColor!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(160)
  headline?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(5000)
  about?: string | null;

  @IsOptional()
  @IsUUID()
  heroArtworkId?: string | null;

  @IsArray()
  @ArrayMaxSize(12, { message: 'Tối đa 12 tác phẩm nổi bật' })
  @IsUUID('all', { each: true })
  featuredArtworkIds!: string[];

  @IsBoolean()
  showPrices!: boolean;

  @IsBoolean()
  newsletterEnabled!: boolean;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(120)
  newsletterTitle?: string | null;

  @IsOptional()
  @Transform(trimOrNull)
  @IsEmail({}, { message: 'Email liên hệ không hợp lệ' })
  @MaxLength(320)
  contactEmail?: string | null;
}

/** Khách đăng ký nhận bản tin trên trang portfolio. */
export class SubscribeDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(320)
  email!: string;

  @IsOptional()
  @Transform(trimOrNull)
  @IsString()
  @MaxLength(255)
  fullName?: string | null;

  /** Bẫy bot: ô ẩn, người thật để trống. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}
