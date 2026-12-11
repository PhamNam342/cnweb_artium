import {
  SellerProfile,
  SellerVerificationStatus,
  SocialLinks,
} from './entities/seller-profile.entity';

export class SellerWebsiteResponse {
  id!: string;
  type!: string;
  title!: string;
  url!: string;
  displayOrder!: number;
  isVisible!: boolean;
}

export class SellerProfileResponse {
  id!: string;
  userId!: string;
  slug!: string;
  displayName!: string;
  profileType!: string;
  bio!: string | null;
  avatarUrl!: string | null;
  coverImageUrl!: string | null;
  location!: string | null;
  socialLinks!: SocialLinks;
  verificationStatus!: string;
  verifiedAt!: Date | null;
  isFeatured!: boolean;
  websites!: SellerWebsiteResponse[];
  createdAt!: Date;
  /** Chỉ có khi chủ hồ sơ xem. */
  taxCode?: string | null;
  businessAddress?: Record<string, string> | null;
  /** Ghi chú của quản trị viên khi duyệt / từ chối xác minh (chỉ chủ hồ sơ thấy). */
  verificationNote?: string | null;
  verificationRequestedAt?: Date | null;
}

export function toSellerResponse(
  p: SellerProfile,
  isOwner: boolean,
): SellerProfileResponse {
  const websites = (p.websites ?? [])
    .filter((w) => isOwner || w.isVisible)
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((w) => ({
      id: w.id,
      type: w.type,
      title: w.title,
      url: w.url,
      displayOrder: w.displayOrder,
      isVisible: w.isVisible,
    }));
  return {
    id: p.id,
    userId: p.userId,
    slug: p.slug,
    displayName: p.displayName,
    profileType: p.profileType,
    bio: p.bio,
    avatarUrl: p.avatarUrl,
    coverImageUrl: p.coverImageUrl,
    location: p.location,
    socialLinks: p.socialLinks,
    verificationStatus: p.verificationStatus,
    verifiedAt: p.verifiedAt,
    isFeatured: p.isFeatured,
    websites,
    createdAt: p.createdAt,
    ...(isOwner
      ? {
          taxCode: p.taxCode,
          businessAddress: p.businessAddress,
          verificationNote: p.verificationNote,
          verificationRequestedAt: p.verificationRequestedAt,
        }
      : {}),
  };
}

/** Thẻ nghệ sĩ trong danh sách công khai (không kèm website, thông tin pháp lý). */
export class SellerCardResponse {
  id!: string;
  userId!: string;
  slug!: string;
  displayName!: string;
  profileType!: string;
  avatarUrl!: string | null;
  location!: string | null;
  isVerified!: boolean;
  isFeatured!: boolean;
}

export function toSellerCard(p: SellerProfile): SellerCardResponse {
  return {
    id: p.id,
    userId: p.userId,
    slug: p.slug,
    displayName: p.displayName,
    profileType: p.profileType,
    avatarUrl: p.avatarUrl,
    location: p.location,
    isVerified: p.verificationStatus === SellerVerificationStatus.Verified,
    isFeatured: p.isFeatured,
  };
}
