import { PageQueryDto } from '@app/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MomentMediaType } from '../entities/moment.entity';
import { MOMENT_LIMITS } from '../moment-rules';

/** Chuỗi rỗng / toàn khoảng trắng => null. */
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

export class MomentUploadTicketDto {
  @ApiProperty({ enum: MomentMediaType })
  @IsEnum(MomentMediaType, { message: 'mediaType phải là image hoặc video' })
  mediaType!: MomentMediaType;
}

/** Kết quả Cloudinary trả về sau khi upload bằng vé ở trên. */
export class MomentMediaDto {
  @IsString()
  @MaxLength(255)
  publicId!: string;

  @IsInt()
  @Min(1)
  version!: number;

  @IsString()
  @MaxLength(128)
  signature!: string;

  @ApiProperty({ enum: MomentMediaType })
  @IsEnum(MomentMediaType, { message: 'mediaType phải là image hoặc video' })
  mediaType!: MomentMediaType;
}

export class CreateMomentDto {
  @IsDefined({ message: 'Thiếu ảnh hoặc video' })
  @ValidateNested()
  @Type(() => MomentMediaDto)
  media!: MomentMediaDto;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(MOMENT_LIMITS.maxCaption, {
    message: `Chú thích tối đa ${MOMENT_LIMITS.maxCaption} ký tự`,
  })
  caption?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MOMENT_LIMITS.maxArtworks, {
    message: `Gắn tối đa ${MOMENT_LIMITS.maxArtworks} tác phẩm`,
  })
  @ArrayUnique({ message: 'Tác phẩm gắn kèm bị trùng' })
  @IsUUID('all', { each: true })
  artworkIds?: string[];
}

export class MyMomentsQueryDto extends PageQueryDto {
  @ApiProperty({ enum: ['active', 'expired'], required: false })
  @IsOptional()
  @IsIn(['active', 'expired'])
  status: 'active' | 'expired' = 'active';
}

/** Feed moment công khai: all = mọi người, following = người mình theo dõi (cần đăng nhập). */
export class MomentFeedQueryDto extends PageQueryDto {
  @ApiProperty({ enum: ['all', 'following'], required: false })
  @IsOptional()
  @IsIn(['all', 'following'])
  scope: 'all' | 'following' = 'all';
}
