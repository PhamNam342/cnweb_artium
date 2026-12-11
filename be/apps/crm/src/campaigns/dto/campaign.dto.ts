import { PageQueryDto } from '@app/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { CampaignStatus, RecipientStatus } from '../campaign.entity';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Nội dung là chữ thường (server tự dựng HTML: đoạn, xuống dòng, link). */
export class SaveCampaignDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Nhập tên chiến dịch' })
  @MaxLength(255)
  name!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Nhập tiêu đề email' })
  @MaxLength(255)
  subject!: string;

  @IsString()
  @IsNotEmpty({ message: 'Nhập nội dung email' })
  @MaxLength(20000)
  body!: string;

  /** Rỗng = gửi tất cả khách đang nhận email. */
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  segmentIds!: string[];
}

export class ScheduleCampaignDto {
  /** Bỏ trống / null = gửi ngay. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({}, { message: 'Thời gian hẹn gửi không hợp lệ' })
  scheduledAt?: string | null;
}

export class CampaignListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: CampaignStatus })
  @IsOptional()
  @IsEnum(CampaignStatus)
  status?: CampaignStatus;
}

export class RecipientListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: RecipientStatus })
  @IsOptional()
  @IsEnum(RecipientStatus)
  status?: RecipientStatus;
}

export class AudienceQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').filter(Boolean) : value,
  )
  @IsArray()
  @IsUUID('4', { each: true })
  segmentIds?: string[];
}
