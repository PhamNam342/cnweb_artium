import { PageQueryDto } from '@app/common';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SavePayoutAccountDto {
  /** Mã BIN ngân hàng theo VietQR (6 số, VD 970436 = Vietcombank). */
  @Transform(trim)
  @Matches(/^\d{6,8}$/, { message: 'Mã BIN ngân hàng gồm 6–8 chữ số' })
  bankBin!: string;

  @Transform(trim)
  @IsString()
  @Length(2, 255, { message: 'Vui lòng nhập tên ngân hàng' })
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
  @Length(2, 255, { message: 'Vui lòng nhập tên chủ tài khoản' })
  accountName!: string;
}

export class PayoutListQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['pending', 'processing', 'paid', 'failed'])
  status?: 'pending' | 'processing' | 'paid' | 'failed';
}

export class MarkPayoutPaidDto {
  @Transform(trim)
  @IsString()
  @Length(3, 64, { message: 'Mã giao dịch chuyển khoản từ 3 đến 64 ký tự' })
  transferReference!: string;
}

export class MarkPayoutFailedDto {
  @Transform(trim)
  @IsString()
  @Length(5, 255, { message: 'Lý do từ 5 đến 255 ký tự' })
  reason!: string;
}
