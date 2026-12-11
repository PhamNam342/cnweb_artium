import { PageQueryDto } from '@app/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { InviteDelivery, InviteRsvp } from '../entities/event-invite.entity';
import { EVENT_RULES } from '../event-rules';

/** Số người tối đa trong một lần gửi lời mời. */
export const INVITE_BATCH_MAX = 500;
/** Tổng số lời mời tối đa cho một sự kiện. */
export const INVITES_PER_EVENT_MAX = 2000;

const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};

export class InviteRecipientDto {
  @ApiProperty({ example: 'minh.tran@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(320)
  email!: string;

  @ApiPropertyOptional({ example: 'Trần Minh' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  name?: string | null;
}

export class SendInvitesDto {
  @ApiProperty({ type: [InviteRecipientDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Chọn ít nhất một người nhận' })
  @ArrayMaxSize(INVITE_BATCH_MAX, {
    message: `Mỗi lần mời tối đa ${INVITE_BATCH_MAX} người`,
  })
  @ValidateNested({ each: true })
  @Type(() => InviteRecipientDto)
  recipients!: InviteRecipientDto[];

  @ApiPropertyOptional({ description: 'Lời nhắn riêng kèm trong email' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(2000)
  message?: string | null;
}

export class InvitesQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: InviteRsvp })
  @IsOptional()
  @IsEnum(InviteRsvp)
  rsvp?: InviteRsvp;

  @ApiPropertyOptional({ enum: InviteDelivery })
  @IsOptional()
  @IsEnum(InviteDelivery)
  delivery?: InviteDelivery;

  @ApiPropertyOptional({ description: 'Tìm theo tên / email' })
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  q?: string | null;
}

export class RsvpDto {
  @ApiProperty({ enum: ['going', 'maybe', 'not_going'] })
  @IsIn(['going', 'maybe', 'not_going'], {
    message: 'Phản hồi phải là going, maybe hoặc not_going',
  })
  response!: 'going' | 'maybe' | 'not_going';

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Số người phải là số nguyên' })
  @Min(1)
  @Max(EVENT_RULES.maxGuestsPerRegistration, {
    message: `Mỗi lần đăng ký tối đa ${EVENT_RULES.maxGuestsPerRegistration} người`,
  })
  guestCount?: number;
}
