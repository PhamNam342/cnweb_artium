import { PageQueryDto } from '@app/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { EVENT_RULES } from '../event-rules';
import {
  EventStatus,
  EventType,
  EventVisibility,
} from '../entities/event.entity';
import { RegistrationStatus } from '../entities/event-registration.entity';

/** Chuỗi rỗng / toàn khoảng trắng => null. */
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class EventLocationDto {
  @ApiProperty({ enum: ['offline', 'online'] })
  @IsIn(['offline', 'online'], {
    message: 'Hình thức phải là offline hoặc online',
  })
  mode!: 'offline' | 'online';

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  venue?: string | null;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @Transform(trimToNull)
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'Link tham gia không hợp lệ' },
  )
  @MaxLength(1024)
  url?: string | null;
}

/** Kết quả Cloudinary trả về sau khi upload ảnh bìa bằng vé upload. */
export class EventCoverDto {
  @IsString()
  @MaxLength(255)
  publicId!: string;

  @IsInt()
  @Min(1)
  version!: number;

  @IsString()
  @MaxLength(128)
  signature!: string;
}

/** Tạo / sửa sự kiện (gửi đủ form). cover: bỏ trống = giữ ảnh cũ, null = gỡ ảnh. */
export class SaveEventDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Nhập tên sự kiện' })
  @MaxLength(EVENT_RULES.titleMax)
  title!: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(EVENT_RULES.descriptionMax)
  description?: string | null;

  @ApiProperty({ enum: EventType })
  @IsEnum(EventType, { message: 'Loại sự kiện không hợp lệ' })
  type!: EventType;

  @ApiPropertyOptional({ enum: EventVisibility })
  @IsOptional()
  @IsEnum(EventVisibility)
  visibility?: EventVisibility;

  @IsISO8601({}, { message: 'Thời gian bắt đầu không hợp lệ' })
  startsAt!: string;

  @IsISO8601({}, { message: 'Thời gian kết thúc không hợp lệ' })
  endsAt!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/, {
    message: 'Múi giờ không hợp lệ',
  })
  @MaxLength(64)
  timezone?: string;

  @IsDefined({ message: 'Thiếu địa điểm' })
  @ValidateNested()
  @Type(() => EventLocationDto)
  location!: EventLocationDto;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'Số chỗ phải là số nguyên' })
  @Min(1, { message: 'Số chỗ phải lớn hơn 0' })
  @Max(EVENT_RULES.maxCapacity)
  capacity?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({}, { message: 'Hạn đăng ký không hợp lệ' })
  registrationDeadline?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => EventCoverDto)
  cover?: EventCoverDto | null;
}

export class EventListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['upcoming', 'past'] })
  @IsOptional()
  @IsIn(['upcoming', 'past'])
  when: 'upcoming' | 'past' = 'upcoming';

  @ApiPropertyOptional({ enum: EventType })
  @IsOptional()
  @IsEnum(EventType)
  type?: EventType;

  @IsOptional()
  @IsUUID()
  organizerId?: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  q?: string | null;
}

export class MyEventsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: EventStatus })
  @IsOptional()
  @IsEnum(EventStatus)
  status?: EventStatus;
}

export class MyRegistrationsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['upcoming', 'past'] })
  @IsOptional()
  @IsIn(['upcoming', 'past'])
  when: 'upcoming' | 'past' = 'upcoming';
}

export class RegistrationsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: RegistrationStatus })
  @IsOptional()
  @IsEnum(RegistrationStatus)
  status?: RegistrationStatus;
}

export class RegisterDto {
  @IsOptional()
  @IsInt({ message: 'Số người phải là số nguyên' })
  @Min(1)
  @Max(EVENT_RULES.maxGuestsPerRegistration, {
    message: `Mỗi lần đăng ký tối đa ${EVENT_RULES.maxGuestsPerRegistration} người`,
  })
  guestCount?: number;
}

export class EventArtworkItemDto {
  @IsUUID()
  artworkId!: string;

  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;
}

export class SetEventArtworksDto {
  @IsArray()
  @ArrayMaxSize(EVENT_RULES.maxArtworks, {
    message: `Tối đa ${EVENT_RULES.maxArtworks} tác phẩm`,
  })
  @ValidateNested({ each: true })
  @Type(() => EventArtworkItemDto)
  items!: EventArtworkItemDto[];
}
