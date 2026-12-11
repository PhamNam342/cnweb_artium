import { PageQueryDto, UserRole } from '@app/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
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
import { SellerVerificationStatus } from '../../sellers/entities/seller-profile.entity';
import { UserStatus } from '../../users/entities/user.entity';

const trimToUndef = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? undefined : t;
};

export const USER_SORTS = ['newest', 'oldest', 'last_login', 'name'] as const;
export type UserSort = (typeof USER_SORTS)[number];

export class AdminUsersQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Tìm theo tên / email / slug nghệ sĩ' })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ enum: USER_SORTS, default: 'newest' })
  @IsOptional()
  @IsIn(USER_SORTS)
  sort?: UserSort;
}

export class SetUserStatusDto {
  @ApiProperty({ enum: UserStatus })
  @IsEnum(UserStatus, { message: 'Trạng thái phải là active hoặc suspended' })
  status!: UserStatus;

  /** Bắt buộc khi khóa. */
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MinLength(3, { message: 'Lý do tối thiểu 3 ký tự' })
  @MaxLength(500)
  reason?: string;
}

export class SetUserRoleDto {
  @ApiProperty({ enum: UserRole })
  @IsEnum(UserRole, { message: 'Vai trò không hợp lệ' })
  role!: UserRole;
}

export class VerificationQueueQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    enum: SellerVerificationStatus,
    default: SellerVerificationStatus.Pending,
  })
  @IsOptional()
  @IsEnum(SellerVerificationStatus)
  status?: SellerVerificationStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class ReviewVerificationDto {
  @ApiProperty({
    enum: [
      SellerVerificationStatus.Verified,
      SellerVerificationStatus.Rejected,
    ],
  })
  @IsIn(
    [SellerVerificationStatus.Verified, SellerVerificationStatus.Rejected],
    {
      message: 'Chỉ có thể duyệt (verified) hoặc từ chối (rejected)',
    },
  )
  status!:
    SellerVerificationStatus.Verified | SellerVerificationStatus.Rejected;

  /** Bắt buộc khi từ chối — người bán sẽ thấy. */
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trimToUndef)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AuditQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  targetId?: string;
}

export class StatsQueryDto {
  @ApiPropertyOptional({ minimum: 7, maximum: 90, default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(90)
  days?: number;
}
