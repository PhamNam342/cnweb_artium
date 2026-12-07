import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';

export class VnpayReturnDto {
  @ApiProperty({
    description:
      'Toàn bộ tham số vnp_* trên URL VNPay trả về (vnp_TxnRef, vnp_ResponseCode, vnp_SecureHash...)',
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  @IsObject()
  params!: Record<string, string>;
}
