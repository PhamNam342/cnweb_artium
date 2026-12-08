import { PageQueryDto } from '@app/common';
import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RefundAccountDto {
  @Transform(trim)
  @IsString()
  @Length(2, 100, { message: 'Vui lòng nhập tên ngân hàng' })
  bankName!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(/\s/g, '') : value,
  )
  @Matches(/^\d{6,20}$/, { message: 'Số tài khoản gồm 6–20 chữ số' })
  accountNumber!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(2, 100, { message: 'Vui lòng nhập tên chủ tài khoản' })
  accountName!: string;
}

/** Người mua yêu cầu hủy đơn đã thanh toán (trước khi nghệ sĩ gửi hàng). */
export class RequestRefundDto {
  @Transform(trim)
  @IsString()
  @Length(5, 255, { message: 'Lý do từ 5 đến 255 ký tự' })
  reason!: string;

  @IsDefined({ message: 'Thiếu tài khoản nhận tiền hoàn' })
  @ValidateNested()
  @Type(() => RefundAccountDto)
  account!: RefundAccountDto;
}

/** Admin tạo hoàn tiền cho một đơn / hóa đơn đã thanh toán (khiếu nại, tiền về khi đơn đã hủy...). */
export class AdminCreateRefundDto {
  @IsOptional()
  @IsUUID('all')
  orderId?: string;

  @IsOptional()
  @IsUUID('all')
  invoiceId?: string;

  @Transform(trim)
  @IsString()
  @Length(5, 255, { message: 'Lý do từ 5 đến 255 ký tự' })
  reason!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => RefundAccountDto)
  account?: RefundAccountDto;
}

export class CompleteRefundDto {
  @Transform(trim)
  @IsString()
  @Length(3, 64, { message: 'Mã giao dịch chuyển khoản từ 3 đến 64 ký tự' })
  bankTransferRef!: string;
}

export class RejectRefundDto {
  @Transform(trim)
  @IsString()
  @Length(5, 255, { message: 'Lý do từ chối từ 5 đến 255 ký tự' })
  reason!: string;
}

export class RefundListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['pending', 'completed', 'rejected'])
  status?: 'pending' | 'completed' | 'rejected';
}
