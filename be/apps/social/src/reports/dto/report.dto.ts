import { PageQueryDto } from '@app/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ReportReason,
  ReportResolution,
  ReportStatus,
  ReportTargetType,
} from '../report.entity';

const trimToUndef = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? undefined : t;
};

export class CreateReportDto {
  @ApiProperty({ enum: ReportTargetType })
  @IsEnum(ReportTargetType, { message: 'Loại nội dung không hợp lệ' })
  targetType!: ReportTargetType;

  @ApiProperty()
  @IsUUID('4', { message: 'Mã nội dung không hợp lệ' })
  targetId!: string;

  @ApiProperty({ enum: ReportReason })
  @IsEnum(ReportReason, { message: 'Chọn lý do báo cáo' })
  reason!: ReportReason;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class AdminReportsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ReportStatus, default: ReportStatus.Open })
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @ApiPropertyOptional({ enum: ReportTargetType })
  @IsOptional()
  @IsEnum(ReportTargetType)
  targetType?: ReportTargetType;
}

export class ResolveReportsDto {
  @ApiProperty({ enum: ReportTargetType })
  @IsEnum(ReportTargetType)
  targetType!: ReportTargetType;

  @ApiProperty()
  @IsUUID('4')
  targetId!: string;

  /**
   * content_hidden: sự kiện / bình luận được ẩn tại đây; tác phẩm thì ẩn trước qua
   * PATCH /admin/artworks/:id/moderation. user_suspended: khóa trước qua PATCH /admin/users/:id/status.
   */
  @ApiProperty({ enum: ReportResolution })
  @IsEnum(ReportResolution, { message: 'Cách xử lý không hợp lệ' })
  resolution!: ReportResolution;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ModerateEventDto {
  @ApiProperty()
  @IsBoolean()
  hidden!: boolean;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MinLength(3, { message: 'Lý do tối thiểu 3 ký tự' })
  @MaxLength(500)
  reason?: string;
}

export class SocialStatsQueryDto {
  @ApiPropertyOptional({ minimum: 7, maximum: 90, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number;
}

export const REPORT_TYPES_IN_SOCIAL = ['event', 'comment'] as const;
export const isSocialTarget = (t: string) =>
  (REPORT_TYPES_IN_SOCIAL as readonly string[]).includes(t);
