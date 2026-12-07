import type { Page } from '../artworks/types';
import { api } from '../lib/api';

/** Thẻ nghệ sĩ / gallery trong danh sách công khai (GET /api/sellers). */
export interface SellerCard {
  id: string;
  /** Trùng sellerId của tác phẩm. */
  userId: string;
  slug: string;
  displayName: string;
  profileType: 'individual' | 'gallery' | 'institution';
  avatarUrl: string | null;
  location: string | null;
  isVerified: boolean;
  isFeatured: boolean;
}

export interface SellerListQuery {
  q?: string;
  location?: string;
  profileType?: string;
  page?: number;
  pageSize?: number;
}

/** Hồ sơ công khai GET /api/sellers/:slug (không có thông tin kinh doanh). */
export interface SellerProfile {
  id: string;
  userId: string;
  slug: string;
  displayName: string;
  profileType: SellerCard['profileType'];
  bio: string | null;
  avatarUrl: string | null;
  coverImageUrl: string | null;
  location: string | null;
  socialLinks: Partial<Record<'instagram' | 'facebook' | 'tiktok' | 'website', string>>;
  verificationStatus: string;
  isFeatured: boolean;
  websites: { id: string; type: string; title: string; url: string }[];
  createdAt: string;
}

export const sellersApi = {
  get: (slug: string, signal?: AbortSignal) =>
    api<SellerProfile>(`/sellers/${encodeURIComponent(slug)}`, { signal }),
  list: (q: SellerListQuery, signal?: AbortSignal) =>
    api<Page<SellerCard>>('/sellers', {
      signal,
      query: {
        q: q.q,
        location: q.location,
        profileType: q.profileType,
        page: q.page ? String(q.page) : undefined,
        pageSize: q.pageSize ? String(q.pageSize) : undefined,
      },
    }),
};

export const PROFILE_TYPE_LABEL: Record<SellerCard['profileType'], string> = {
  individual: 'Nghệ sĩ',
  gallery: 'Gallery',
  institution: 'Tổ chức nghệ thuật',
};
