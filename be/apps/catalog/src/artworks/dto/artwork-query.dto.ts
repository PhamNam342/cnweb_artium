import { PageQueryDto } from '@app/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ArtworkStatus, ListingType } from '../entities/artwork.enums';

export const ARTWORK_SORTS = [
  'newest',
  'oldest',
  'updated',
  'title',
  'price_asc',
  'price_desc',
  'popular',
] as const;
export type ArtworkSort = (typeof ARTWORK_SORTS)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

class BaseArtworkQuery extends PageQueryDto {
  /** Tìm theo tên tác phẩm */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(ListingType)
  listingType?: ListingType;

  @IsOptional()
  @IsIn(ARTWORK_SORTS)
  sort: ArtworkSort = 'newest';
}

/** Kho tác phẩm của seller. Mặc định ẩn tác phẩm đã lưu trữ. */
export class InventoryQueryDto extends BaseArtworkQuery {
  @IsOptional()
  @IsIn([...Object.values(ArtworkStatus), 'all'])
  status?: ArtworkStatus | 'all';

  /** uuid của thư mục, hoặc "none" = chưa xếp thư mục. Bỏ trống = mọi thư mục. */
  @IsOptional()
  @ValidateIf((_, v) => v !== 'none')
  @IsUUID()
  folderId?: string;

  @IsOptional()
  @IsUUID()
  tagId?: string;
}

/** Hướng tranh, tính từ width_cm / height_cm (lệch ≤ 5% coi là vuông). */
export const ORIENTATIONS = ['portrait', 'landscape', 'square'] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

/** Cỡ tranh theo cạnh dài nhất (cm): nhỏ < 46 · vừa < 91 · lớn < 152 · rất lớn < 213 · quá khổ. */
export const SIZE_BUCKETS = {
  small: [0, 46],
  medium: [46, 91],
  large: [91, 152],
  xlarge: [152, 213],
  oversized: [213, null],
} as const;
export type SizeBucket = keyof typeof SIZE_BUCKETS;

const csv = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    : value;

/** Danh sách công khai (trang nghệ sĩ, khám phá). Chỉ tác phẩm đã đăng / đã bán. */
export class PublicArtworkQueryDto extends BaseArtworkQuery {
  @IsOptional()
  @IsUUID()
  sellerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sellerSlug?: string;

  /** slug của tag, VD: son-dau */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  tag?: string;

  /** Nhiều slug cách nhau dấu phẩy: tác phẩm có ÍT NHẤT MỘT tag trong danh sách. */
  @IsOptional()
  @Transform(csv)
  @ArrayMaxSize(20)
  @Matches(/^[a-z0-9-]{1,80}$/, { each: true })
  tags?: string[];

  /** Khoảng giá (VND). Tác phẩm không có giá bị loại khi lọc theo giá. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @IsOptional()
  @IsIn(ORIENTATIONS)
  orientation?: Orientation;

  @IsOptional()
  @IsIn(Object.keys(SIZE_BUCKETS))
  size?: SizeBucket;
}

/** Query thống kê công khai của một nghệ sĩ theo slug. */
export class ArtworkStatsQueryDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  sellerSlug!: string;
}

export interface ArtworkStatsResponse {
  artworkCount: number;
  soldCount: number;
  likeCount: number;
  commentCount: number;
}
