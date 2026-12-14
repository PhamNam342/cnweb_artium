import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

/** Chuỗi rỗng (người dùng xóa ô) => null để xóa giá trị. */
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const v = value.trim();
  return v === '' ? null : v;
};

export class UpdateMeDto {
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @Length(2, 255, { message: 'Họ tên từ 2 đến 255 ký tự' })
  fullName?: string;

  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(1024)
  avatarUrl?: string | null;

  /** Số điện thoại Việt Nam, VD: 0912345678 hoặc +84912345678. Gửi "" hoặc null để xóa. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replace(/[\s.-]/g, '') || null : value,
  )
  @Matches(/^(\+84|0)\d{9,10}$/, { message: 'Số điện thoại không hợp lệ' })
  phone?: string | null;

  /** Thành phố (dùng cho tab "Gần bạn"). Gửi "" hoặc null để xóa. */
  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @Length(1, 100, { message: 'Thành phố tối đa 100 ký tự' })
  city?: string | null;

  /** Slug thể loại quan tâm, VD: ['son-dau', 'nhiep-anh'] */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    each: true,
    message: 'Sở thích không hợp lệ',
  })
  interests?: string[];
}
