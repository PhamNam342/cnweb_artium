import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsUUID,
} from 'class-validator';

/** Lựa chọn trong modal mời (khách / nhóm / "Chọn tất cả khách"). */
export class ResolveAudienceDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  contactIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  segmentIds?: string[];

  /** Mọi khách đang nhận email trong danh bạ. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allContacts?: boolean;
}
