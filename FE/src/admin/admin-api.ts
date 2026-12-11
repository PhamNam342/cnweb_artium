import type { Page, PublicArtwork } from '../artworks/types';
import { api } from '../lib/api';

export type Role = 'collector' | 'seller' | 'admin';
export type UserStatus = 'active' | 'suspended';
export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: Role;
  status: UserStatus;
  emailVerified: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  suspendedAt: string | null;
  seller: {
    id: string;
    slug: string;
    displayName: string;
    profileType: string;
    verificationStatus: VerificationStatus;
  } | null;
}

export interface AuditLog {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
  admin: { id: string; fullName: string; email: string } | null;
}

export interface VerificationItem {
  profileId: string;
  userId: string;
  slug: string;
  displayName: string;
  profileType: string;
  avatarUrl: string | null;
  bio: string | null;
  location: string | null;
  socialLinks: Record<string, string>;
  websites: { title: string | null; url: string; type: string }[];
  taxCode: string | null;
  verificationStatus: VerificationStatus;
  verificationNote: string | null;
  verificationRequestedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  owner: { email: string; fullName: string; status: UserStatus };
}

export interface AdminUserDetail extends AdminUser {
  phone: string | null;
  city: string | null;
  suspensionReason: string | null;
  hasPassword: boolean;
  linkedProviders: string[];
  onboardingCompleted: boolean;
  sellerProfile: VerificationItem | null;
  history: AuditLog[];
}

export interface UserStats {
  total: number;
  byRole: Record<Role, number>;
  suspended: number;
  newInPeriod: number;
  activeLast7Days: number;
  pendingVerification: number;
  daily: { date: string; signups: number }[];
}

export interface SalesStats {
  days: number;
  gmv: number;
  paidOrders: number;
  averageOrderValue: number;
  platformFee: number;
  refunded: number;
  buyers: number;
  pending: {
    refunds: number;
    refundAmount: number;
    payouts: number;
    payoutAmount: number;
    awaitingPayment: number;
    lateShipments: number;
  };
  daily: { date: string; orders: number; gmv: number }[];
  topSellers: {
    sellerId: string;
    displayName: string | null;
    slug: string | null;
    orders: number;
    revenue: number;
  }[];
}

export interface ArtworkStats {
  total: number;
  public: number;
  drafts: number;
  hidden: number;
  soldOut: number;
  newInPeriod: number;
  daily: { date: string; published: number }[];
}

export type ReportTargetType = 'artwork' | 'event' | 'comment' | 'user';
export type ReportReason = 'spam' | 'inappropriate' | 'copyright' | 'scam' | 'harassment' | 'other';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';
export type ReportResolution = 'content_hidden' | 'user_suspended' | 'no_action';

export interface ReportTarget {
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  url: string | null;
  owner: { id: string; fullName: string; sellerSlug: string | null; isActive: boolean } | null;
  hidden: boolean;
  exists: boolean;
}

export interface ReportGroup {
  targetType: ReportTargetType;
  targetId: string;
  reportCount: number;
  reasons: Partial<Record<ReportReason, number>>;
  firstReportedAt: string;
  lastReportedAt: string;
  status: ReportStatus;
  resolution: ReportResolution | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  target: ReportTarget;
}

export interface ReportItem {
  id: string;
  reason: ReportReason;
  note: string | null;
  status: ReportStatus;
  createdAt: string;
  reporter: { id: string; fullName: string; email: string | null } | null;
}

export interface ReportStats {
  open: number;
  openTargets: number;
  resolvedInPeriod: number;
  dismissedInPeriod: number;
  byReason: Partial<Record<ReportReason, number>>;
  events: { upcoming: number; hidden: number; newInPeriod: number };
  commentsInPeriod: number;
}

export type AdminArtwork = PublicArtwork & {
  moderation: { hiddenAt: string; reason: string | null; moderatedBy: string | null } | null;
  sellerActive: boolean;
};

export const adminUsersApi = {
  list: (
    q: { q?: string; role?: Role; status?: UserStatus; sort?: string; page?: number },
    signal?: AbortSignal,
  ) =>
    api<Page<AdminUser>>('/admin/users', {
      signal,
      query: {
        q: q.q || undefined,
        role: q.role,
        status: q.status,
        sort: q.sort,
        page: String(q.page ?? 1),
        pageSize: '20',
      },
    }),
  stats: (days: number, signal?: AbortSignal) =>
    api<UserStats>('/admin/users/stats', { signal, query: { days: String(days) } }),
  get: (id: string, signal?: AbortSignal) => api<AdminUserDetail>(`/admin/users/${id}`, { signal }),
  setStatus: (id: string, status: UserStatus, reason?: string) =>
    api<AdminUserDetail>(`/admin/users/${id}/status`, {
      method: 'PATCH',
      body: { status, ...(reason ? { reason } : {}) },
    }),
  setRole: (id: string, role: Role) =>
    api<AdminUserDetail>(`/admin/users/${id}/role`, { method: 'PATCH', body: { role } }),
  verifications: (
    q: { status?: VerificationStatus; q?: string; page?: number },
    signal?: AbortSignal,
  ) =>
    api<Page<VerificationItem>>('/admin/sellers/verifications', {
      signal,
      query: { status: q.status, q: q.q || undefined, page: String(q.page ?? 1), pageSize: '20' },
    }),
  review: (profileId: string, status: 'verified' | 'rejected', note?: string) =>
    api<VerificationItem>(`/admin/sellers/${profileId}/verification`, {
      method: 'PATCH',
      body: { status, ...(note ? { note } : {}) },
    }),
};

export const adminStatsApi = {
  sales: (days: number, signal?: AbortSignal) =>
    api<SalesStats>('/admin/sales/stats', { signal, query: { days: String(days) } }),
  artworks: (days: number, signal?: AbortSignal) =>
    api<ArtworkStats>('/admin/artworks/stats', { signal, query: { days: String(days) } }),
  reports: (days: number, signal?: AbortSignal) =>
    api<ReportStats>('/admin/reports/stats', { signal, query: { days: String(days) } }),
};

export const moderationApi = {
  reports: (
    q: { status?: ReportStatus; targetType?: ReportTargetType; page?: number },
    signal?: AbortSignal,
  ) =>
    api<Page<ReportGroup>>('/admin/reports', {
      signal,
      query: {
        status: q.status,
        targetType: q.targetType,
        page: String(q.page ?? 1),
        pageSize: '20',
      },
    }),
  reportsFor: (type: ReportTargetType, id: string, signal?: AbortSignal) =>
    api<{ target: ReportTarget; reports: ReportItem[] }>(`/admin/reports/${type}/${id}`, {
      signal,
    }),
  resolve: (body: {
    targetType: ReportTargetType;
    targetId: string;
    resolution: ReportResolution;
    note?: string;
  }) => api<{ resolved: number }>('/admin/reports/resolve', { body }),
  artworks: (
    q: { q?: string; moderation?: 'visible' | 'hidden'; page?: number },
    signal?: AbortSignal,
  ) =>
    api<Page<AdminArtwork>>('/admin/artworks', {
      signal,
      query: {
        q: q.q || undefined,
        moderation: q.moderation,
        page: String(q.page ?? 1),
        pageSize: '20',
      },
    }),
  moderateArtwork: (id: string, hidden: boolean, reason?: string) =>
    api<AdminArtwork>(`/admin/artworks/${id}/moderation`, {
      method: 'PATCH',
      body: { hidden, ...(reason ? { reason } : {}) },
    }),
  moderateEvent: (id: string, hidden: boolean, reason?: string) =>
    api<{ id: string; hidden: boolean }>(`/admin/content/events/${id}`, {
      method: 'PATCH',
      body: { hidden, ...(reason ? { reason } : {}) },
    }),
};

/** Người dùng gửi báo cáo vi phạm. */
export const reportsApi = {
  create: (body: {
    targetType: ReportTargetType;
    targetId: string;
    reason: ReportReason;
    note?: string;
  }) => api<{ id: string; status: string; duplicate: boolean }>('/reports', { body }),
};

export const ROLE_LABEL: Record<Role, string> = {
  collector: 'Nhà sưu tầm',
  seller: 'Nghệ sĩ',
  admin: 'Quản trị viên',
};

export const VERIFICATION_LABEL: Record<VerificationStatus, string> = {
  unverified: 'Chưa xác minh',
  pending: 'Chờ duyệt',
  verified: 'Đã xác minh',
  rejected: 'Bị từ chối',
};

export const REASON_LABEL: Record<ReportReason, string> = {
  spam: 'Spam / quảng cáo',
  inappropriate: 'Nội dung không phù hợp',
  copyright: 'Vi phạm bản quyền',
  scam: 'Lừa đảo',
  harassment: 'Quấy rối / xúc phạm',
  other: 'Lý do khác',
};

export const TARGET_LABEL: Record<ReportTargetType, string> = {
  artwork: 'Tác phẩm',
  event: 'Sự kiện',
  comment: 'Bình luận',
  user: 'Tài khoản',
};

export const RESOLUTION_LABEL: Record<ReportResolution, string> = {
  content_hidden: 'Đã ẩn nội dung',
  user_suspended: 'Đã khóa tài khoản',
  no_action: 'Không vi phạm',
};

export const AUDIT_LABEL: Record<string, string> = {
  'user.suspended': 'Khóa tài khoản',
  'user.reactivated': 'Mở khóa',
  'user.role_changed': 'Đổi vai trò',
  'seller.verified': 'Duyệt xác minh',
  'seller.rejected': 'Từ chối xác minh',
};
