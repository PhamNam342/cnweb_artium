import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lowerAll = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? (value as unknown[]).map((v) =>
        typeof v === 'string' ? v.trim().toLowerCase() : v,
      )
    : value;

export class PrivateViewArtworkDto {
  @IsUUID('4')
  artworkId!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

export class SavePrivateViewDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Nhập tên bộ sưu tập' })
  @MaxLength(255)
  title!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  /** Theo thứ tự hiển thị. */
  @IsArray()
  @ArrayMinSize(1, { message: 'Chọn ít nhất 1 tác phẩm' })
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => PrivateViewArtworkDto)
  artworks!: PrivateViewArtworkDto[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({}, { message: 'Ngày hết hạn không hợp lệ' })
  expiresAt?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(100000)
  maxViews?: number | null;

  @IsOptional()
  @IsBoolean()
  showPrices?: boolean;

  @IsOptional()
  @IsBoolean()
  allowPurchase?: boolean;

  /**
   * Mật khẩu: bỏ qua = giữ nguyên, null hoặc "" = bỏ mật khẩu, chuỗi = đặt mới.
   */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsString()
  @MinLength(4, { message: 'Mật khẩu tối thiểu 4 ký tự' })
  @MaxLength(100)
  password?: string | null;
}

export class InvitePrivateViewDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  contactIds?: string[];

  /** Mời mọi khách đang nhận email trong danh bạ ("Chọn tất cả khách"). */
  @IsOptional()
  @IsBoolean()
  allContacts?: boolean;

  /** Mời mọi khách (đang nhận email) trong các nhóm này. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  segmentIds?: string[];

  @IsOptional()
  @Transform(lowerAll)
  @IsArray()
  @ArrayMaxSize(100)
  @IsEmail({}, { each: true, message: 'Email không hợp lệ' })
  emails?: string[];

  /** Email mới chưa có trong danh bạ: thêm vào danh bạ (nguồn "thủ công"). Mặc định có. */
  @IsOptional()
  @IsBoolean()
  addToContacts?: boolean;

  /** Gửi email mời. Mặc định có. */
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}

export class UnlockPrivateViewDto {
  @IsString()
  @IsNotEmpty({ message: 'Nhập mật khẩu' })
  @MaxLength(100)
  password!: string;
}

export class PublicViewQueryDto {
  /** Id người được mời (link trong email) để ghi nhận đã xem. */
  @IsOptional()
  @IsUUID('4')
  i?: string;
}
