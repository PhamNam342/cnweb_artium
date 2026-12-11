import { PageQueryDto } from '@app/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ContactSource, ContactStatus } from '../contact.entity';

const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const lowerTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
/** Nhãn: bỏ khoảng trắng thừa, chữ thường, bỏ trùng, bỏ rỗng. */
const normalizeTags = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? [
        ...new Set(
          value
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim().toLowerCase().replace(/\s+/g, ' '))
            .filter(Boolean),
        ),
      ]
    : value;

export const CONTACT_SORTS = ['recent', 'spent', 'last_order', 'name'] as const;
export type ContactSort = (typeof CONTACT_SORTS)[number];

export class ContactListQueryDto extends PageQueryDto {
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(100)
  q?: string | null;

  @ApiPropertyOptional({ enum: ContactStatus })
  @IsOptional()
  @IsIn(Object.values(ContactStatus))
  status?: ContactStatus;

  @ApiPropertyOptional({ enum: ContactSource })
  @IsOptional()
  @IsIn(Object.values(ContactSource))
  source?: ContactSource;

  @IsOptional()
  @Transform(lowerTrim)
  @IsString()
  @MaxLength(40)
  tag?: string;

  @IsOptional()
  @IsUUID()
  segmentId?: string;

  @IsOptional()
  @IsIn(CONTACT_SORTS)
  sort: ContactSort = 'recent';
}

class ContactFields {
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(255)
  fullName?: string | null;

  @IsOptional()
  @Transform(trimToNull)
  @Matches(/^[0-9+().\s-]{6,20}$/, { message: 'Số điện thoại không hợp lệ' })
  phone?: string | null;

  @IsOptional()
  @Transform(normalizeTags)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class CreateContactDto extends ContactFields {
  @Transform(lowerTrim)
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(320)
  email!: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class UpdateContactDto extends ContactFields {
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  /** Chỉ được chuyển sang 'unsubscribed' (khách xin ngừng) hoặc bật lại từ 'bounced'. */
  @IsOptional()
  @IsIn([ContactStatus.Active, ContactStatus.Unsubscribed])
  status?: ContactStatus;
}

export class ImportContactRowDto extends ContactFields {
  @Transform(lowerTrim)
  @IsEmail({}, { message: 'Email không hợp lệ' })
  @MaxLength(320)
  email!: string;
}

export class ImportContactsDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'File không có dòng nào' })
  @ArrayMaxSize(1000, { message: 'Mỗi lần nhập tối đa 1000 khách' })
  @ValidateNested({ each: true })
  @Type(() => ImportContactRowDto)
  rows!: ImportContactRowDto[];
}

export class BulkContactsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  ids!: string[];

  @IsIn(['add_tag', 'remove_tag', 'delete'])
  action!: 'add_tag' | 'remove_tag' | 'delete';

  @IsOptional()
  @Transform(lowerTrim)
  @IsString()
  @MaxLength(40)
  tag?: string;
}
