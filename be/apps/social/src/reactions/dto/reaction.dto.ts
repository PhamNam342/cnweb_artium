import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsUUID,
} from 'class-validator';

/** Đối tượng like được: tác phẩm, moment, bình luận. */
export const LIKEABLE_TYPES = ['artwork', 'moment', 'comment'] as const;
export type LikeableType = (typeof LIKEABLE_TYPES)[number];

export class ReactionStatusDto {
  @ApiProperty({ enum: LIKEABLE_TYPES })
  @IsIn(LIKEABLE_TYPES)
  targetType!: LikeableType;

  @ApiProperty({ type: [String], description: '1–100 id, không trùng' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids!: string[];
}

export interface ReactionState {
  liked: boolean;
  count: number;
}
