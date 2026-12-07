import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export const MAX_LINE_QUANTITY = 20;

export class AddCartItemDto {
  @ApiProperty()
  @IsUUID('all', { message: 'artworkId không hợp lệ' })
  artworkId!: string;

  @ApiProperty({ required: false, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_LINE_QUANTITY)
  quantity?: number;
}

export class UpdateCartItemDto {
  @ApiProperty()
  @IsInt()
  @Min(1, { message: 'Số lượng tối thiểu là 1' })
  @Max(MAX_LINE_QUANTITY)
  quantity!: number;
}
