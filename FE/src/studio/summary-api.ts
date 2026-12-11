import { api } from '../lib/api';

export interface SaleView {
  artworkId: string | null;
  title: string;
  price: number;
  soldAt: string;
}

/** Khối "Sales Statistics" (Figma) — công khai trên trang nghệ sĩ. */
export interface PublicSalesStats {
  salesCount: number;
  averagePrice: number | null;
  medianPrice: number | null;
  lastSales: SaleView[];
}

export interface SellerSalesStats extends PublicSalesStats {
  days: number;
  revenue: number;
  orderNet: number;
  orders: number;
  invoicesPaid: number;
  itemsSold: number;
  buyers: number;
  toShip: number;
  daily: { date: string; revenue: number; sales: number }[];
  topArtworks: { artworkId: string | null; title: string; sold: number; revenue: number }[];
}

export interface SellerArtworkSummary {
  days: number;
  counts: { total: number; published: number; soldOut: number; drafts: number; hidden: number };
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  viewsInPeriod: number;
  daily: { date: string; views: number }[];
  topViewed: {
    id: string;
    title: string;
    status: string;
    coverImageUrl: string | null;
    views: number;
    likes: number;
    comments: number;
  }[];
}

export interface SellerSocialStats {
  days: number;
  followers: number;
  newFollowers: number;
  dailyFollowers: { date: string; followers: number }[];
  registrations: number;
  upcomingEvents: {
    id: string;
    title: string;
    startsAt: string;
    registeredCount: number;
    capacity: number | null;
  }[];
}

const q = (days: number) => ({ days: String(days) });

/** Số liệu trang Summary: mỗi khối một service (commerce / catalog / social). */
export const summaryApi = {
  sales: (days: number, signal?: AbortSignal) =>
    api<SellerSalesStats>('/seller-stats/me', { signal, query: q(days) }),
  artworks: (days: number, signal?: AbortSignal) =>
    api<SellerArtworkSummary>('/artworks/mine/summary', { signal, query: q(days) }),
  social: (days: number, signal?: AbortSignal) =>
    api<SellerSocialStats>('/social-stats/me', { signal, query: q(days) }),
  publicSales: (sellerId: string, signal?: AbortSignal) =>
    api<PublicSalesStats>(`/seller-stats/${sellerId}`, { signal }),
};
