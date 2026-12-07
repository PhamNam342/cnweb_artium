import { PageQueryDto } from '@app/common';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SellerOrderListQueryDto extends PageQueryDto {
  /** confirmed = chờ giao, shipped = đang giao, delivered = đã giao. */
  @IsOptional()
  @IsIn(['confirmed', 'shipped', 'delivered'])
  status?: 'confirmed' | 'shipped' | 'delivered';
}

export class ShipSellerOrderDto {
  @Transform(trim)
  @IsString()
  @Length(2, 64, { message: 'Vui lòng nhập đơn vị vận chuyển' })
  carrier!: string;

  @Transform(trim)
  @IsString()
  @Length(3, 64, { message: 'Mã vận đơn từ 3 đến 64 ký tự' })
  trackingNumber!: string;
}
