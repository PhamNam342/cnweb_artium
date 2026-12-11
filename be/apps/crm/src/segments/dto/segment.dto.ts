import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SegmentType } from '../segment.entity';
import type { SegmentField, SegmentOp } from '../segment.entity';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export const SEGMENT_FIELDS: SegmentField[] = [
  'total_spent',
  'total_orders',
  'last_order_days',
  'source',
  'tag',
  'created_days',
];
export const SEGMENT_OPS: SegmentOp[] = ['gte', 'lte', 'eq', 'neq'];

export class SegmentRuleDto {
  @IsIn(SEGMENT_FIELDS, { message: 'Điều kiện không hợp lệ' })
  field!: SegmentField;

  @IsIn(SEGMENT_OPS, { message: 'Phép so sánh không hợp lệ' })
  op!: SegmentOp;

  @IsNotEmpty({ message: 'Thiếu giá trị điều kiện' })
  value!: string | number;
}

export class SaveSegmentDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Nhập tên nhóm' })
  @MaxLength(255)
  name!: string;

  @ApiProperty({ enum: SegmentType })
  @IsEnum(SegmentType)
  type!: SegmentType;

  @ValidateIf((o: SaveSegmentDto) => o.type === SegmentType.Dynamic)
  @IsArray()
  @ArrayMinSize(1, { message: 'Nhóm theo điều kiện cần ít nhất 1 điều kiện' })
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SegmentRuleDto)
  rules?: SegmentRuleDto[];

  /** Nhóm tĩnh: thêm sẵn các khách này khi tạo. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID('4', { each: true })
  contactIds?: string[];
}

export class PreviewSegmentDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SegmentRuleDto)
  rules!: SegmentRuleDto[];
}

export class SegmentMembersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @IsUUID('4', { each: true })
  contactIds!: string[];
}
